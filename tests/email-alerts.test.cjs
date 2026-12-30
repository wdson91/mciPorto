const { test } = require('node:test');
const assert = require('node:assert/strict');
const { emptyState } = require('../apps/web/dist-server/db/mongo.js');
const { buildAlertEmail, saveEmailAlerts, scheduleEmailAlerts } = require('../apps/web/dist-server/core/email-alerts.js');
const { maintenance } = require('../apps/web/dist-server/core/notifications.js');
const { sendNext } = require('../apps/web/dist-server/core/mailer.js');

const admin = { id: 'admin', role: 'admin', active: true, email: 'admin@example.test' };
const now = new Date('2026-12-29T10:00:00Z'); // Tuesday

test('alertas por e-mail separam categorias entre pastor e secretaria e enviam via mailer', async () => {
  const state = emptyState();
  state.contacts.a = { id: 'a', name: 'Ana Rita', status: 'active', birth: '1990-12-29' };
  state.welcomes.w1 = { id: 'w1', name: 'Novo Visitante', phone: '+351910000001', status: 'pending', at: now.toISOString() };
  state.services.s1 = {
    id: 's1', date: '2026-12-27', order: 1, status: 'approved',
    counts: { adults: 75, includedVolunteers: 16, roomVolunteers: 3, auditoriumKids: 13, mciKids: 0, visitors: 11 },
  };
  state.events.e1 = { id: 'e1', date: '2026-12-27', title: 'Evento pendente', status: 'pending', category: 'event', participants: 20 };

  assert.throws(() => saveEmailAlerts(state, admin, {
    recipients: [{ label: 'Pastor', email: 'invalido', topics: ['birthdays'], time: '09:00' }],
  }, now), { status: 422 });
  assert.throws(() => saveEmailAlerts(state, admin, {
    recipients: [{ label: 'Pastor', email: 'pastor@example.test', topics: [], time: '09:00' }],
  }, now), { status: 422 });

  const saved = saveEmailAlerts(state, admin, {
    recipients: [
      { label: 'Pastor', email: 'pastor@example.test', enabled: true, topics: ['birthdays', 'people'], time: '09:00' },
      { label: 'Secretaria', email: 'secretaria@example.test', enabled: true, topics: ['birthdays', 'forms'], time: '09:00' },
    ],
  }, now);
  assert.equal(saved.length, 2);

  const pastorMail = buildAlertEmail(state, saved[0], now, 'https://app.example.test');
  assert.ok(pastorMail.text.includes('Ana Rita'));
  assert.ok(pastorMail.text.includes('acolhimento'));
  assert.ok(!pastorMail.text.includes('Formulário semanal'));

  const secretaryMail = buildAlertEmail(state, saved[1], now, 'https://app.example.test');
  assert.ok(secretaryMail.text.includes('Ana Rita'));
  assert.ok(secretaryMail.text.includes('Formulário semanal'));
  assert.ok(secretaryMail.text.includes('1 ficha(s) de evento a aguardar validação'));
  assert.ok(!secretaryMail.text.includes('acolhimento'));

  // Maintenance queues exactly once per recipient per day
  maintenance(state, now);
  maintenance(state, now);
  assert.equal(Object.keys(state.deliveries).length, 2);
  assert.equal(scheduleEmailAlerts(state, now), 0);

  const sentMessages = [];
  const store = { transaction: fn => fn(state) };
  const prevOrigin = process.env.WEB_ORIGIN;
  process.env.WEB_ORIGIN = 'https://app.example.test';
  try {
    await sendNext(store, { sendMail: async msg => { sentMessages.push(msg); return { accepted: [msg.to] }; } });
    await sendNext(store, { sendMail: async msg => { sentMessages.push(msg); return { accepted: [msg.to] }; } });
  } finally {
    if (prevOrigin === undefined) delete process.env.WEB_ORIGIN;
    else process.env.WEB_ORIGIN = prevOrigin;
  }
  assert.equal(sentMessages.length, 2);
  assert.ok(sentMessages.some(msg => msg.to === 'pastor@example.test' && msg.text.includes('acolhimento')));
  assert.ok(sentMessages.some(msg => msg.to === 'secretaria@example.test' && msg.text.includes('Formulário semanal')));
});
