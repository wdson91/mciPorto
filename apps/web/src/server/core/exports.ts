import Excel from 'exceljs';
import PDFDocument from 'pdfkit';
import { minorBaptisms } from './domain';

const labels: Record<string, string> = {
  sundayServices: 'Cultos de domingo',
  services: 'Cultos aprovados',
  adults: 'Adultos sem voluntários',
  volunteers: 'Voluntários',
  auditoriumKids: 'Crianças no auditório',
  mciKids: 'Crianças MCI Kids',
  visitors: 'Visitantes',
  attendance: 'Presenças',
  average: 'Média por culto',
  eventParticipants: 'Participantes em eventos',
  impact: 'Impacto',
  cmc: 'Conclusões do CMC',
};
const civil = (value: string) => value ? value.split('-').reverse().join('/') : '';

function indicators(result: any) {
  return [
    ...Object.entries(labels).map(([field, label]) => [label, result[field] ?? 'Sem dados']),
    ['Crianças/Adolescentes Batizados:', minorBaptisms(result.baptisms)],
    ['Batismos (adultos)', result.baptisms.adults],
  ];
}

function heading(report: any) {
  return [
    report.church,
    civil(report.start) + ' a ' + civil(report.end),
    report.version ? 'Versão ' + report.version : report.incomplete ? 'Provisório (fichas em validação)' : 'Provisório',
  ];
}

export async function render(data: any): Promise<Buffer> {
  if (data.format === 'pdf' && data.frozenPdf) return Buffer.from(data.frozenPdf, 'base64');
  if (data.format === 'xlsx') {
    const workbook = new Excel.Workbook();
    const sheet = workbook.addWorksheet(data.kind === 'contacts' ? 'Agenda' : 'Indicadores');
    sheet.columns = Array.from({ length: 6 }, (_, index) => ({ width: index === 0 ? 34 : 24 }));
    if (data.kind === 'contacts') {
      sheet.addRow(['Agenda', data.filters.status === 'archived' ? 'Arquivo' : 'Ativos']);
      sheet.addRow(['Pesquisa', String(data.filters.q || ''), 'Mês de nascimento', String(data.filters.birthMonth || '')]);
      sheet.addRow(['Nome', 'Telefone', 'E-mail', 'Nascimento', 'Boas-vindas', 'Notas']);
      for (const row of data.rows) sheet.addRow([row.name, row.phone, row.email, civil(row.birth), civil(row.welcomed), row.notes]);
    } else {
      for (const value of heading(data.report)) sheet.addRow([value]);
      sheet.addRows(indicators(data.report));
      const events = workbook.addWorksheet('Eventos');
      events.addRow(['Data', 'Evento', 'Participantes']);
      for (const row of data.report.events) events.addRow([civil(row.date), row.title, row.participants]);
      const evolution = workbook.addWorksheet('Evolução');
      evolution.addRow(['Data', 'Presenças', 'Estado']);
      for (const row of data.report.evolution) {
        evolution.addRow([civil(row.date), row.attendance, row.provisional == null ? '' : row.provisional ? 'Provisório' : 'Fechado']);
      }
    }
    for (const item of workbook.worksheets) item.getRow(1).font = { bold: true, color: { argb: 'FF103A40' } };
    return Buffer.from(await workbook.xlsx.writeBuffer());
  }
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: 'A4', margin: 52, info: { Title: 'Relatório de presenças' } });
    const chunks: Buffer[] = [];
    doc.on('data', (chunk: Buffer) => chunks.push(chunk));
    doc.on('error', reject);
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    const [church, range, status] = heading(data.report);
    doc.fillColor('#153540').fontSize(23).text(church);
    doc.fontSize(13).text(range).text(status).moveDown();
    doc.fillColor('#182229').fontSize(10);
    for (const [label, value] of indicators(data.report)) doc.text(label + '  ' + value);
    if (data.report.events.length) {
      doc.moveDown().fontSize(14).text('Eventos').fontSize(10);
      for (const row of data.report.events) doc.text(civil(row.date) + '  ' + row.title + '  ' + row.participants);
    }
    doc.moveDown().fontSize(14).text('Evolução').fontSize(10);
    for (const row of data.report.evolution) doc.text(civil(row.date) + '  ' + row.attendance + (row.provisional ? ' (provisório)' : ''));
    doc.end();
  });
}
