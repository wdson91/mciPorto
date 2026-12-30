import { posix as path } from 'node:path';
import yauzl from 'yauzl';
import { SaxesParser } from 'saxes';
import { date, phone, email, serviceTotals, requireThat, RuleError } from './domain';

export const maxFile = 5 * 1024 * 1024;
const maxExpansion = 24 * 1024 * 1024;

async function spreadsheet(buffer: Buffer): Promise<Record<string, string>> {
  requireThat(Buffer.isBuffer(buffer) && buffer.length <= maxFile, 'O ficheiro excede o limite de 5 MB.');
  return new Promise((resolve, reject) => {
    yauzl.fromBuffer(buffer, { lazyEntries: true, validateEntrySizes: true }, (error: any, zip: any) => {
      if (error) return reject(error);
      const files: Record<string, string> = Object.create(null);
      let expansion = 0;
      let entries = 0;
      const fail = (err: any) => { zip.close(); reject(err); };
      zip.on('error', fail);
      zip.on('end', () => resolve(files));
      zip.on('entry', (entry: any) => {
        expansion += entry.uncompressedSize;
        if (++entries > 1000 || expansion > maxExpansion || (entry.generalPurposeBitFlag & 1)) return fail(new Error('Limite de expansão'));
        const filename = entry.fileName;
        if (!/^(\[Content_Types\]\.xml|xl\/(workbook\.xml|_rels\/workbook\.xml\.rels|sharedStrings\.xml|worksheets\/[\w.-]+\.xml))$/.test(filename)) return zip.readEntry();
        if (Object.hasOwn(files, filename)) return fail(new Error('Entrada duplicada'));
        zip.openReadStream(entry, (err: any, stream: any) => {
          if (err) return fail(err);
          const chunks: Buffer[] = [];
          stream.on('error', fail);
          stream.on('data', (chunk: Buffer) => chunks.push(chunk));
          stream.on('end', () => { files[filename] = Buffer.concat(chunks).toString('utf8'); zip.readEntry(); });
        });
      });
      zip.readEntry();
    });
  });
}

function readXml(xml: string, open: (tag: any) => void, close: (tag: any) => void = () => {}, onText: (text: string) => void = () => {}) {
  if (!xml) throw new Error('Ficheiro XML ausente');
  const parser = new SaxesParser();
  parser.on('doctype', () => { throw new Error('DTD'); });
  parser.on('opentag', open);
  parser.on('closetag', close);
  parser.on('text', onText);
  parser.on('cdata', onText);
  parser.write(xml).close();
}

function sheet(files: Record<string, string>, name: string) {
  let ref: string | undefined;
  let date1904 = false;
  readXml(files['xl/workbook.xml'], ({ name: tag, attributes: a }) => {
    if (tag === 'sheet' && a.name === name) ref = a['r:id'];
    if (tag === 'workbookPr') date1904 = ['1', 'true'].includes(a.date1904);
  });
  let target: string | undefined;
  readXml(files['xl/_rels/workbook.xml.rels'], ({ name: tag, attributes: a }) => {
    if (tag === 'Relationship' && ref && a.Id === ref && a.TargetMode !== 'External') target = a.Target;
  });
  if (!target) throw new Error('Folha ausente');
  const shared: string[] = [];
  let readingText = false;
  let value = '';
  if (files['xl/sharedStrings.xml']) {
    readXml(files['xl/sharedStrings.xml'], ({ name: tag }) => {
      if (tag === 'si') value = '';
      if (tag === 't') readingText = true;
    }, ({ name: tag }) => {
      if (tag === 't') readingText = false;
      if (tag === 'si') shared.push(value);
    }, chunk => { if (readingText) value += chunk; });
  }
  const result: Array<{ line: number; cells: Record<string, any> }> = [];
  let row: { line: number; cells: Record<string, any> } | undefined;
  let column: string | undefined;
  let type: string | undefined;
  const filename = target.startsWith('/') ? target.slice(1) : path.normalize(path.join('xl', target));
  readXml(files[filename], ({ name: tag, attributes: a }) => {
    if (tag === 'row') row = { line: Number(a.r), cells: {} };
    if (tag === 'c') {
      column = /^[A-Z]+/.exec(a.r ?? '')?.[0];
      type = a.t;
      value = '';
    }
    if (tag === 'v' || (tag === 't' && type === 'inlineStr')) readingText = true;
  }, ({ name: tag }) => {
    if (tag === 'v' || tag === 't') readingText = false;
    if (tag === 'c' && row && column && value !== '') {
      if (type === 's') row.cells[column] = shared[Number(value)];
      else if (type === 'inlineStr' || type === 'str') row.cells[column] = value;
      else if (!type || type === 'n') row.cells[column] = Number(value);
      else if (type === 'd') row.cells[column] = value.slice(0, 10);
    }
    if (tag === 'row' && row) {
      if (result.length >= 10000) throw new Error('Limite de linhas');
      result.push(row);
      row = undefined;
    }
  }, chunk => { if (readingText) value += chunk; });
  return { result, date1904 };
}

const asString = (value: any) => String(value ?? '').trim();
const months = ['JANEIRO', 'FEVEREIRO', 'MARÇO', 'ABRIL', 'MAIO', 'JUNHO', 'JULHO', 'AGOSTO', 'SETEMBRO', 'OUTUBRO', 'NOVEMBRO', 'DEZEMBRO'];

function importContacts({ result, date1904 }: { result: Array<{ line: number; cells: Record<string, any> }>; date1904: boolean }) {
  const header = result.find(({ cells: c }) => c.B === 'NOME' && c.F === 'DATA DE NASCIMENTO');
  requireThat(header, 'Não foi encontrado o cabeçalho da agenda.');
  const rows = result.filter(({ line, cells }) => line > header.line && asString(cells.B)).map(({ line, cells: c }) => {
    const issues: string[] = [];
    let birth = '';
    if (!asString(c.F)) issues.push('Nascimento em falta');
    else {
      try {
        if (typeof c.F === 'number' && c.F > 60 && c.F <= 2958465) {
          birth = new Date(Date.UTC(date1904 ? 1904 : 1899, date1904 ? 0 : 11, date1904 ? 1 : 30) + Math.trunc(c.F) * 86400000).toISOString().slice(0, 10);
        } else if (typeof c.F === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(c.F)) birth = date(c.F);
        date(birth);
        if (birth < '1910-01-01' || birth > new Date().toISOString().slice(0, 10)) throw new Error();
      } catch {
        birth = '';
        issues.push('Nascimento atípico');
      }
    }
    let telephone = '';
    let mail = '';
    try { telephone = phone(asString(c.C), true); } catch { issues.push('Telefone para revisão'); }
    try { mail = email(asString(c.E), true); } catch { issues.push('E-mail para revisão'); }
    if (c.G || c.H) issues.push('Notas e parentesco para revisão');
    if (c.D || c.I) issues.push('Campos adicionais excluídos');
    return { line, source: asString(c.A) || String(line), issues, data: { name: asString(c.B), birth, phone: telephone, email: mail } };
  });
  return { rows, empty: 0 };
}

function importServices({ result }: { result: Array<{ line: number; cells: Record<string, any> }> }) {
  const header = result.find(({ cells: c }) => c.B === 'MÊS' && c.D === 'DOMINGO' && asString(c.G).includes('AUDITÓRIO'));
  const yearRow = result.find(({ cells: c }) => /^ANO \d{4}$/.test(asString(c.B)));
  requireThat(header && yearRow, 'Não foi encontrado o cabeçalho ou ano do histórico.');
  const year = yearRow.cells.B.slice(-4);
  let empty = 0;
  const rows: any[] = [];
  for (const { line, cells: c } of result) {
    const month = months.indexOf(asString(c.B).toUpperCase()) + 1;
    if (line <= header.line || !month || !Number.isInteger(c.D) || !c.C) continue;
    const day = date([year, String(month).padStart(2, '0'), String(c.D).padStart(2, '0')].join('-'));
    requireThat(new Date(day).getUTCDay() === 0, 'O histórico contém uma data que não é domingo.');
    const num = (key: string) => typeof c[key] === 'number' ? c[key] : 0;
    const counts = {
      adults: num('G'),
      includedVolunteers: num('P'),
      roomVolunteers: num('J') + num('L'),
      auditoriumKids: num('I'),
      mciKids: num('K') + num('M'),
      visitors: num('N'),
    };
    const totals = serviceTotals(counts);
    if (!totals.attendance && !num('R')) { empty++; continue; }
    const issues: string[] = [];
    if (totals.attendance !== num('R') || (c.N != null && typeof c.N !== 'number')) issues.push('Contagem histórica para revisão');
    rows.push({ line, source: day + ':1', issues, data: { date: day, order: 1, counts } });
  }
  return { rows, empty };
}

export async function parseWorkbook(buffer: Buffer, kind: string) {
  requireThat(['contacts', 'services'].includes(kind), 'Tipo de importação inválido.');
  try {
    const files = await spreadsheet(buffer);
    const macro = files['[Content_Types].xml']?.includes('macroEnabled.main+xml');
    requireThat(kind === 'contacts' ? macro : !macro, 'O formato do ficheiro não corresponde ao modelo.');
    return kind === 'contacts' ? importContacts(sheet(files, 'CONTATO')) : importServices(sheet(files, 'PLANO ANUAL'));
  } catch (error) {
    if (error instanceof RuleError) throw error;
    throw new RuleError(422, 'Não foi possível ler o modelo da planilha.');
  }
}
