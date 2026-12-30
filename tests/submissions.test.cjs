const { test } = require('node:test');
const assert = require('node:assert/strict');
const { emptyState } = require('../apps/web/dist-server/db/mongo.js');
const { operate } = require('../apps/web/dist-server/core/operations.js');
const { randomUUID } = require('node:crypto');

const office = { id: 'secretary', name: 'Secretaria de teste', role: 'secretary' };
const pastor = { id: 'pastor', role: 'pastor' };
const date = '2026-12-27';
const now = new Date('2026-12-28T10:00:00Z');
const counts = { adults: 75, includedVolunteers: 16, roomVolunteers: 3, auditoriumKids: 2, mciKids: 11, visitors: 11 };
const answer = (entry, label) => new Map(entry.answers).get(label);

test('guarda um retrato de cada envio, incluindo correções confirmadas, e protege reenvios de rede', async () => {
  const state = emptyState();
  state.services.one = { date, counts: { ...counts }, status: 'approved' };
  const weekly = () => operate(state, office, 'reports.weekly', { date }, {}, now);
  const history = (query = {}) => operate(state, office, 'reports.submissions', query, {}, now);
  const firstDraft = (await weekly()).submissionDraft;
  assert.equal(firstDraft.answers.find(([label]) => label === 'Visitantes')[1], 11);
  const first = { date, confirm: true, key: randomUUID(), stamp: firstDraft.stamp, values: firstDraft.answers.map(([, value]) => value) };
  first.values[firstDraft.answers.findIndex(([label]) => label === 'Visitantes')] = '12';
  const register = (body, time = now) => operate(state, office, 'reports.submitted', body, {}, time);
  await assert.rejects(register({ ...first, confirm: false }), { status: 422 });
  const a = await register(first);
  assert.equal(a.number, 1);
  assert.equal(a.authorName, office.name);
  assert.equal(answer(a, 'Visitantes'), 12);
  assert.equal((await register(first)).id, a.id);
  assert.equal((await history()).entries.length, 1);
  state.services.one.counts.visitors = 14;
  assert.equal((await weekly()).needsReview, true);
  const b = await register({ date, confirm: true, key: randomUUID() }, new Date(+now + 61000));
  assert.equal(b.number, 2);
  assert.equal((await weekly()).needsReview, false);
  assert.deepEqual((await history({ date })).entries.map(item => answer(item, 'Visitantes')), [14, 12]);
  assert.equal((await history({ date: '2027-01-03' })).entries.length, 0);
  await assert.rejects(operate(state, pastor, 'reports.submissions', {}, {}, now), { status: 403 });
});
test('preserva o registo legado sem reconstruir respostas e indica quando as fichas mudaram', async () => {
  const state = emptyState();
  const start = '2026-12-21';
  state.submissions[start] = { start, end: date, at: '2026-12-27T18:00:00Z', author: office.id, stamp: 'legacy' };
  state.services.one = { date, counts: { ...counts }, status: 'approved' };
  const report = await operate(state, office, 'reports.weekly', { date }, {}, now);
  state.services.one.counts.visitors = 20;
  const entry = await operate(state, office, 'reports.submitted', { date, confirm: true, key: randomUUID(),
    stamp: report.submissionDraft.stamp, values: report.submissionDraft.answers.map(([, value]) => value) }, {}, now);
  assert.equal(entry.number, 2);
  assert.equal(answer(entry, 'Visitantes'), 11);
  const history = await operate(state, office, 'reports.submissions', { date }, {}, now);
  assert.equal(history.entries[1].answers, null);
  assert.equal((await operate(state, office, 'reports.weekly', { date }, {}, now)).needsReview, true);
});
