const { test } = require('node:test');
const assert = require('node:assert/strict');
const { emptyState } = require('../apps/web/dist-server/db/mongo.js');
const { buildTodayReminders } = require('../apps/web/dist-server/core/reminders.js');
const { operate } = require('../apps/web/dist-server/core/operations.js');
const { randomUUID } = require('node:crypto');

const secretary = { id: 'sec', name: 'Secretaria', role: 'secretary' };
const pastor = { id: 'pas', name: 'Pastor', role: 'pastor' };
const assistant = { id: 'ast', name: 'Assistente', role: 'assistant' };

test('lembretes diários mostram aniversários de hoje e próximos 3 dias atravessando o mês', () => {
  const state = emptyState();
  state.contacts.a = { id: 'a', name: 'Ana', status: 'active', birth: '1990-01-31' };
  state.contacts.b = { id: 'b', name: 'Bruno', status: 'active', birth: '1988-02-02' };
  state.contacts.c = { id: 'c', name: 'Carla', status: 'active', birth: '1985-02-10' };
  state.relationships.r1 = { id: 'r1', from: 'a', to: 'b', type: 'spouse', wedding: '2018-01-31' };

  const now = new Date('2026-01-31T10:00:00Z');
  const sec = buildTodayReminders(state, secretary, now);
  assert.equal(sec.birthdaysToday.length, 2); // Ana birth + wedding
  assert.equal(sec.birthdaysUpcoming.length, 1); // Bruno on 02/02
  assert.equal(sec.birthdaysUpcoming[0].names[0], 'Bruno');

  const pas = buildTodayReminders(state, pastor, now);
  assert.equal(pas.birthdaysToday.length, 2);
  assert.equal(pas.weeklyForm, null);

  const ast = buildTodayReminders(state, assistant, now);
  assert.equal(ast.birthdaysToday.length, 0);
  assert.equal(ast.birthdaysUpcoming.length, 0);
  assert.equal(ast.weeklyForm, null);
});

test('lembrete do formulário semanal ativa com cultos aprovados, desativa após envio e reativa se alterado', async () => {
  const state = emptyState();
  const counts = { adults: 75, includedVolunteers: 16, roomVolunteers: 3, auditoriumKids: 13, mciKids: 0, visitors: 11 };
  // Sunday 2026-12-27
  state.services.s1 = { id: 's1', date: '2026-12-27', order: 1, status: 'approved', counts };

  const mondayMorning = new Date('2026-12-28T09:00:00Z');
  const before = buildTodayReminders(state, secretary, mondayMorning);
  assert.ok(before.weeklyForm);
  assert.equal(before.weeklyForm.status, 'pending');
  assert.equal(before.weeklyForm.attendance, 102);

  await operate(state, secretary, 'reports.submitted', { date: '2026-12-27', confirm: true, key: randomUUID() }, {}, mondayMorning);
  const afterSubmit = buildTodayReminders(state, secretary, mondayMorning);
  assert.equal(afterSubmit.weeklyForm, null);

  state.services.s1.counts.visitors = 15;
  const afterEdit = buildTodayReminders(state, secretary, mondayMorning);
  assert.ok(afterEdit.weeklyForm);
  assert.equal(afterEdit.weeklyForm.status, 'needs_review');
});
