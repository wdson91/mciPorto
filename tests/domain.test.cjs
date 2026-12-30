const { test } = require('node:test');
const assert = require('node:assert/strict');
const { serviceTotals, report, period, archiveDeadline, anniversary, lisbonClock } = require('../apps/web/dist-server/core/domain.js');

const counts = { adults: 75, includedVolunteers: 16, roomVolunteers: 3, auditoriumKids: 13, mciKids: 0, visitors: 11 };
test('a ficha de referência soma 102 e conta visitantes uma vez', () => {
  assert.deepEqual(serviceTotals(counts), { adults: 59, volunteers: 19, auditoriumKids: 13, mciKids: 0, visitors: 11, attendance: 102 });
  assert.throws(() => serviceTotals({ ...counts, includedVolunteers: 76 }));
  assert.throws(() => serviceTotals({ ...counts, visitors: null }));
});
test('semana atravessa o ano e eventos aprovados têm totais independentes', () => {
  assert.deepEqual(period('weekly', '2027-01-01'), ['2026-12-28', '2027-01-03']);
  const date = '2027-01-03';
  const result = report([{ date, order: 1, status: 'approved', counts }, { date, order: 2, status: 'pending', counts }],
    [{ date, status: 'approved', category: 'event', participants: 30, title: 'Encontro' },
     { date, status: 'approved', category: 'baptism', participants: 0, metrics: { adults: 2 } },
     { date, status: 'pending', category: 'event', participants: 50 }], 'weekly', date);
  assert.equal(result.attendance, 102);
  assert.equal(result.eventParticipants, 30);
  assert.equal(result.baptisms.adults, 2);
  assert.equal(result.incomplete, true);
});
test('retenção, anos comuns e relógio civil de Lisboa', () => {
  assert.equal(archiveDeadline('2024-02-29'), '2025-02-28');
  assert.equal(anniversary('2000-02-29', 2026), '2026-02-28');
  assert.deepEqual(lisbonClock(new Date('2026-03-29T08:00:00Z')), { date: '2026-03-29', time: '09:00' });
  assert.deepEqual(lisbonClock(new Date('2026-10-25T09:00:00Z')), { date: '2026-10-25', time: '09:00' });
});
