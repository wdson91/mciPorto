const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { emptyState } = require('../apps/web/dist-server/db/mongo.js');
const { operate } = require('../apps/web/dist-server/core/operations.js');
const { maintenance } = require('../apps/web/dist-server/core/notifications.js');
const { sendNext } = require('../apps/web/dist-server/core/mailer.js');

const admin = { id: 'admin', role: 'admin', active: true, email: 'admin@example.test' };
const now = new Date('2026-03-29T08:00:00Z');

test('um casal gera um aviso por canal e a reativação cancela a eliminação', async () => {
  const state = emptyState();
  state.users[admin.id] = admin;
  const run = (action, data, params) => operate(state, admin, action, data, params, now);
  const a = await run('contacts.create', { name: 'Pessoa A', phone: '912345678' });
  const b = await run('contacts.create', { name: 'Pessoa B', phone: '912345679' });
  await run('relationships.create', { from: a.id, to: b.id, type: 'spouse', wedding: '2000-03-29' });
  await run('relationships.create', { from: b.id, to: a.id, type: 'spouse', wedding: '2000-03-29' });
  const rule = { type: 'wedding', frequency: 'daily', time: '09:00', recipients: [admin.id], channels: ['inApp', 'email'], enabled: true };
  await run('rules.update', { rules: [rule, rule] });
  maintenance(state, new Date('2026-03-29T07:59:00Z'));
  assert.equal(Object.keys(state.deliveries).length, 0);
  maintenance(state, now);
  maintenance(state, now);
  assert.equal(Object.keys(state.deliveries).length, 2);
  assert.equal(Object.values(state.deliveries)[0].contactIds.length, 2);
  const archived = await run('contacts.archive', { version: a.version }, { id: a.id });
  await run('contacts.reactivate', { version: archived.version }, { id: a.id });
  maintenance(state, new Date('2027-03-29T08:00:00Z'));
  assert.equal(state.contacts[a.id].status, 'active');
  await run('contacts.archive', { version: state.contacts[a.id].version }, { id: a.id });
  state.months['2026-03'] = { status: 'closed', versions: [{ number: 1, report: { attendance: 102 } }] };
  maintenance(state, new Date('2027-03-01T10:00:00Z'));
  assert.ok(Object.values(state.deliveries).some(item => item.kind === 'retention'));
  maintenance(state, new Date('2027-03-29T08:00:00Z'));
  assert.equal(state.contacts[a.id], undefined);
  assert.ok(state.contacts[b.id]);
  assert.equal(Object.keys(state.relationships).length, 0);
  assert.equal(state.months['2026-03'].versions[0].report.attendance, 102);
});
test('falha temporária de e-mail permite repetir; entrega ambígua aguarda revisão', async () => {
  const state = emptyState();
  state.users[admin.id] = admin;
  state.contacts.person = { status: 'active' };
  const id = 'notice';
  state.deliveries[id] = { id, recipient: admin.id, contactIds: ['person'], kind: 'birth', status: 'queued', attempts: 0 };
  const store = { transaction: operation => operation(state) };
  const previous = process.env.WEB_ORIGIN;
  process.env.WEB_ORIGIN = 'https://app.example.test';
  try {
    await sendNext(store, { sendMail: async () => { throw Object.assign(new Error(), { responseCode: 451 }); } });
    assert.equal(state.deliveries[id].status, 'queued');
    assert.ok(state.deliveries[id].retryAt > Date.now());
    state.deliveries[id].retryAt = 0;
    await sendNext(store, { sendMail: async () => { throw Object.assign(new Error(), { code: 'ETIMEDOUT' }); } });
    assert.equal(state.deliveries[id].status, 'uncertain');
    assert.equal(await sendNext(store, { sendMail: () => assert.fail('não deve repetir') }), false);
  } finally { if (previous === undefined) delete process.env.WEB_ORIGIN; else process.env.WEB_ORIGIN = previous; }
});
test('reimportação confirma o mesmo lote e preserva as referências por linha', { skip: !fs.existsSync('docs/2026 Agenda de Contatos.xlsm') || !fs.existsSync('docs/Plano Assistentes 2026.xlsx') }, async () => {
  const state = emptyState();
  const run = (action, data, params) => operate(state, admin, action, data, params, now);
  for (const [kind, file, count] of [['contacts', '2026 Agenda de Contatos.xlsm', 192], ['services', 'Plano Assistentes 2026.xlsx', 35]]) {
    const data = { kind, buffer: fs.readFileSync('docs/' + file) };
    const first = await run('imports.create', data);
    const result = await run('imports.commit', { review: true, acceptIssues: true }, { id: first.id });
    assert.equal(result.summary.created, count);
    assert.ok(result.rows.every(row => row.target && !row.data));
    const repeated = await run('imports.create', data);
    assert.equal(repeated.id, first.id);
    assert.equal(Object.keys(state[kind]).length, count);
  }
  assert.equal(Object.values(state.services).filter(row => row.status === 'approved').length, 0);
});
