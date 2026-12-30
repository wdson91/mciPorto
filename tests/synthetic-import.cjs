const Excel = require('../apps/web/node_modules/exceljs');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { parseWorkbook } = require('../apps/web/dist-server/core/imports.js');

module.exports = function syntheticImportTest() {
  test('o modelo sintético exclui a coluna nominal e separa domingos vazios', async () => {
    const workbook = new Excel.Workbook();
    const sheet = workbook.addWorksheet('PLANO ANUAL');
    sheet.getCell('B3').value = 'ANO 2026';
    sheet.getCell('B7').value = 'MÊS';
    sheet.getCell('D7').value = 'DOMINGO';
    sheet.getCell('G7').value = 'Nº ADULTOS AUDITÓRIO total';
    for (const [cell, value] of Object.entries({
      B8: 'JANEIRO', C8: '1ª', D8: 4, G8: 75, I8: 2, J8: 1, K8: 7, L8: 2, M8: 4, N8: 11,
      O8: 'Nome sintético excluído', P8: 16, R8: 102,
      B9: 'JANEIRO', C9: '2ª', D9: 11, R9: 0,
    })) sheet.getCell(cell).value = value;
    const result = await parseWorkbook(Buffer.from(await workbook.xlsx.writeBuffer()), 'services');
    assert.equal(result.empty, 1);
    assert.deepEqual(result.rows[0].data.counts, { adults: 75, includedVolunteers: 16, roomVolunteers: 3, auditoriumKids: 2, mciKids: 11, visitors: 11 });
    assert.ok(!JSON.stringify(result).includes('Nome sintético'));
  });
};
