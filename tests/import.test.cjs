const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { parseWorkbook } = require('../apps/web/dist-server/core/imports.js');
const { serviceTotals } = require('../apps/web/dist-server/core/domain.js');
require('./synthetic-import.cjs')();
const supplied = file => ({ skip: !fs.existsSync('docs/' + file) });

test('reconcilia o histórico a partir das fichas, incluindo agosto', supplied('Plano Assistentes 2026.xlsx'), async () => {
  const { rows, empty } = await parseWorkbook(fs.readFileSync('docs/Plano Assistentes 2026.xlsx'), 'services');
  assert.equal(rows.length, 35);
  assert.equal(empty, 17);
  assert.equal(rows.reduce((sum, row) => sum + serviceTotals(row.data.counts).attendance, 0), 2441);
  const august = rows.filter(row => row.data.date.startsWith('2026-08'));
  assert.equal(august.length, 5);
  assert.equal(august.reduce((sum, row) => sum + row.data.counts.visitors, 0), 16);
  assert.equal(august.reduce((sum, row) => sum + serviceTotals(row.data.counts).attendance, 0), 333);
});
test('contabiliza as linhas e exceções da agenda sem inferir consentimento', supplied('2026 Agenda de Contatos.xlsm'), async () => {
  const { rows } = await parseWorkbook(fs.readFileSync('docs/2026 Agenda de Contatos.xlsm'), 'contacts');
  assert.equal(rows.length, 192);
  assert.equal(new Set(rows.map(row => row.data.name)).size, 191);
  assert.equal(rows.filter(row => row.issues.includes('Nascimento atípico')).length, 19);
  assert.equal(rows.filter(row => row.issues.includes('Nascimento em falta')).length, 2);
  assert.ok(rows.every(row => !Object.hasOwn(row.data, 'consent')));
});
