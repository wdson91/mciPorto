const { test } = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { operate } = require('../apps/web/dist-server/core/operations.js');
const { emptyState } = require('../apps/web/dist-server/db/mongo.js');
const { render } = require('../apps/web/dist-server/core/exports.js');
const assistant = { id: 'a', role: 'assistant' };
const secretary = { id: 's', role: 'secretary' };
const admin = { id: 'x', role: 'admin' };
const pastor = { id: 'p', role: 'pastor' };
const now = new Date('2026-09-06T09:00:00Z');

test('fluxo transacional de ficha, acolhimentos e versões mensais', async () => {
  const state = emptyState();
  const run = (user, action, body = {}, params = {}) => operate(state, user, action, body, params, now);
  const counts = { adults: 75, includedVolunteers: 16, roomVolunteers: 3, auditoriumKids: 13, mciKids: 0, visitors: 11 };
  const draft = { date: '2026-09-06', order: 1, counts, key: randomUUID() };
  const service = await run(assistant, 'services.create', draft);
  assert.deepEqual(await run(assistant, 'services.create', draft), service);
  const params = { id: service.id };
  const submit = await run(assistant, 'services.submit', { version: 1, key: randomUUID() }, params);
  await assert.rejects(run(assistant, 'services.approve', { version: submit.version, key: randomUUID() }, params), { status: 403 });
  const monthly = () => run(pastor, 'reports.monthly', { date: draft.date });
  assert.equal((await monthly()).attendance, 0);
  for (let i = 0; i < 4; i++) await run(assistant, 'welcomes.create', { name: 'Pessoa de teste', phone: '912345678', consent: true, notice: '1' });
  assert.equal((await run(secretary, 'welcomes.list')).length, 4);
  const approved = await run(secretary, 'services.approve', { version: submit.version, key: randomUUID() }, params);
  assert.equal((await monthly()).attendance, 102);
  const month = { month: '2026-09' };
  await run(secretary, 'months.close', {}, month);
  const pdfRequest = { kind: 'monthly', date: draft.date, format: 'pdf', confirm: true, version: 1 };
  const pdf = await render(await run(secretary, 'exports', pdfRequest));
  assert.equal(pdf.subarray(0, 4).toString(), '%PDF');
  const change = { ...draft, counts: { ...counts, visitors: 10 }, version: approved.version, key: randomUUID() };
  await assert.rejects(run(secretary, 'services.update', change, params), { status: 409 });
  await run(secretary, 'months.reopen', { reason: 'Corrigir a contagem' }, month);
  const updated = await run(secretary, 'services.update', change, params);
  await run(secretary, 'services.approve', { version: updated.version, key: randomUUID() }, params);
  await run(secretary, 'months.close', {}, month);
  assert.deepEqual((await run(pastor, 'months.versions', {}, month)).map(item => item.report.attendance), [102, 101]);
  assert.deepEqual(await render(await run(secretary, 'exports', pdfRequest)), pdf);
});

test('homónimos, acesso por perfil e eliminação sem apagar familiares', async () => {
  const state = emptyState();
  const run = (user, action, body = {}, params = {}) => operate(state, user, action, body, params, now);
  const data = { name: 'Pessoa de teste', phone: '912345678' };
  const first = await run(secretary, 'contacts.create', data);
  const second = await run(secretary, 'contacts.create', data);
  assert.notEqual(first.id, second.id);
  await run(secretary, 'relationships.create', { from: first.id, to: second.id, type: 'spouse', wedding: '2020-09-06' });
  assert.equal((await run(pastor, 'birthdays', { month: '2026-09' })).length, 1);
  await assert.rejects(run(pastor, 'contacts.create', data), { status: 403 });
  await assert.rejects(run(assistant, 'exports', { kind: 'contacts' }), { status: 403 });
  await run(secretary, 'contacts.archive', { version: first.version }, { id: first.id });
  assert.equal((await run(pastor, 'birthdays', { month: '2026-09' })).length, 0);
  await run(admin, 'contacts.delete', { confirm: first.id }, { id: first.id });
  assert.equal((await run(secretary, 'contacts.get', {}, { id: second.id })).relationships.length, 0);
});

test('elimina rascunhos de eventos e bloqueia eliminação de fichas enviadas ou de terceiros', async () => {
  const state = emptyState();
  const run = (user, action, body = {}, params = {}) => operate(state, user, action, body, params, now);
  const otherAssistant = { id: 'a2', role: 'assistant' };
  const draft = await run(assistant, 'events.create', {
    date: '2026-09-06', category: 'event', formEvent: '', title: 'Rascunho local', responsible: 'Resp', participants: 10, key: randomUUID(),
  });
  await assert.rejects(run(otherAssistant, 'events.delete', { version: draft.version }, { id: draft.id }), { status: 403 });
  assert.deepEqual(await run(assistant, 'events.delete', { version: draft.version }, { id: draft.id }), { deleted: true });
  assert.equal(state.events[draft.id], undefined);

  const submitted = await run(assistant, 'events.create', {
    date: '2026-09-06', category: 'event', formEvent: '', title: 'Enviado', responsible: 'Resp', participants: 12, key: randomUUID(),
  });
  const pending = await run(assistant, 'events.submit', { version: submitted.version, key: randomUUID() }, { id: submitted.id });
  await assert.rejects(run(assistant, 'events.delete', { version: pending.version }, { id: pending.id }), { status: 409 });
  await assert.rejects(run(secretary, 'events.delete', { version: pending.version }, { id: pending.id }), { status: 409 });
  const approved = await run(secretary, 'events.approve', { version: pending.version, key: randomUUID() }, { id: pending.id });
  await assert.rejects(run(admin, 'events.delete', { version: approved.version }, { id: approved.id }), { status: 409 });
});
