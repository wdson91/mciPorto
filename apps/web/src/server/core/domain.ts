export class RuleError extends Error {
  status: number;
  fields: string[];

  constructor(status: number, message: string, fields: string[] = []) {
    super(message);
    this.status = status;
    this.fields = fields;
  }
}

export function requireThat(condition: any, message: string, status = 422, fields: string[] = []): asserts condition {
  if (!condition) throw new RuleError(status, message, fields);
}

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
const iso = (value: Date) => value.toISOString().slice(0, 10);

export function date(value: any): string {
  requireThat(typeof value === 'string' && ISO_DATE.test(value) && value >= '1900-01-01' && value <= '9998-12-31', 'Indique uma data válida.');
  const result = new Date(value + 'T00:00:00Z');
  requireThat(Number.isFinite(+result) && iso(result) === value, 'Indique uma data válida.');
  return value;
}

export function shift(value: string, days: number): string {
  const d = new Date(date(value) + 'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() + days);
  return iso(d);
}

export function anniversary(value: string, year: number): string {
  const suffix = value.slice(4);
  return suffix === '-02-29' && new Date(Date.UTC(year, 1, 29)).getUTCMonth() !== 1 ? year + '-02-28' : year + suffix;
}

export const archiveDeadline = (value: string) => anniversary(value, Number(value.slice(0, 4)) + 1);

const lisbonFormatter = new Intl.DateTimeFormat('sv-SE', {
  timeZone: 'Europe/Lisbon',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
});

export function lisbonClock(instant: Date) {
  const parts = Object.fromEntries(lisbonFormatter.formatToParts(instant).map(({ type, value }) => [type, value]));
  return { date: [parts.year, parts.month, parts.day].join('-'), time: [parts.hour, parts.minute].join(':') };
}

export const countFields = ['adults', 'includedVolunteers', 'roomVolunteers', 'auditoriumKids', 'mciKids', 'visitors'] as const;

export function integer(value: any, field: string, min = 0, max = 1000000): number {
  requireThat(Number.isSafeInteger(value) && value >= min && value <= max, 'Indique um número inteiro válido.', 422, [field]);
  return value;
}

export function serviceTotals(counts: any) {
  for (const field of countFields) integer(counts?.[field], field);
  const { includedVolunteers, roomVolunteers, auditoriumKids, mciKids, visitors } = counts;
  requireThat(
    includedVolunteers <= counts.adults,
    'Os voluntários incluídos não podem exceder os adultos do auditório.',
    422,
    ['includedVolunteers'],
  );
  const adults = counts.adults - includedVolunteers;
  const volunteers = includedVolunteers + roomVolunteers;
  return { adults, volunteers, auditoriumKids, mciKids, visitors, attendance: adults + volunteers + auditoriumKids + mciKids + visitors };
}

export function period(kind: string, value: string): [string, string] {
  date(value);
  if (kind === 'weekly') {
    const start = shift(value, -((new Date(value).getUTCDay() + 6) % 7));
    return [start, shift(start, 6)];
  }
  if (kind === 'monthly') return [value.slice(0, 7) + '-01', iso(new Date(Date.UTC(+value.slice(0, 4), +value.slice(5, 7), 0)))];
  requireThat(kind === 'annual', 'Período inválido.');
  return [value.slice(0, 4) + '-01-01', value.slice(0, 4) + '-12-31'];
}

export const groups = ['children', 'youth', 'adults'] as const;
export const minorBaptisms = (metrics: any) => metrics?.minors ?? ((metrics?.children ?? 0) + (metrics?.youth ?? 0));

export function report(services: any[], events: any[], kind: string, value: string) {
  const [start, end] = period(kind, value);
  const within = (row: any) => row.date >= start && row.date <= end;
  const totals = { adults: 0, volunteers: 0, auditoriumKids: 0, mciKids: 0, visitors: 0, attendance: 0 };
  const result: any = {
    kind, start, end, ...totals, services: 0, sundayServices: 0, average: null, incomplete: false,
    eventParticipants: 0, impact: 0, cmc: 0, baptisms: { children: 0, youth: 0, adults: 0, minors: 0 },
    events: [], evolution: [],
  };
  const byDate = new Map<string, number>();
  for (const row of services.filter(within)) {
    if (row.status !== 'approved') { result.incomplete = true; continue; }
    const numbers = serviceTotals(row.counts);
    for (const field of Object.keys(totals)) result[field] += numbers[field as keyof typeof numbers];
    result.services++;
    if (new Date(row.date).getUTCDay() === 0) result.sundayServices++;
    byDate.set(row.date, (byDate.get(row.date) ?? 0) + numbers.attendance);
  }
  for (const row of events.filter(within).sort((a, b) => a.date.localeCompare(b.date) || (a.title ?? '').localeCompare(b.title ?? '') || a.participants - b.participants)) {
    if (row.status !== 'approved') { result.incomplete = true; continue; }
    if (row.category === 'event') {
      result.eventParticipants += row.participants;
      result.events.push({ title: row.title, participants: row.participants, date: row.date, ...(row.formEvent !== undefined ? { formEvent: row.formEvent } : {}) });
    }
    if (row.category === 'impact') result.impact += row.participants;
    if (row.category === 'baptism') {
      for (const group of groups) result.baptisms[group] += row.metrics?.[group] ?? 0;
      result.baptisms.minors += minorBaptisms(row.metrics);
    }
    if (row.category === 'cmc') result.cmc += row.metrics?.completed ?? 0;
  }
  if (result.services) result.average = Math.round(result.attendance * 10 / result.services) / 10;
  result.evolution = [...byDate.entries()].sort().map(([day, attendance]) => ({ date: day, attendance }));
  return result;
}

export function text(value: any, field: string, max = 160, optional = false): string {
  if (optional && (value === undefined || value === null || value === '')) return '';
  requireThat(typeof value === 'string' && value.trim() && value.trim().length <= max, 'Preencha o campo com um valor válido.', 422, [field]);
  return value.trim();
}

export function email(value: any, optional = false): string {
  const normalized = text(value, 'email', 254, optional).toLowerCase();
  requireThat(!normalized || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalized), 'Indique um e-mail válido.', 422, ['email']);
  return normalized;
}

export function phone(value: any, optional = false): string {
  const raw = text(value, 'phone', 40, optional);
  if (!raw) return '';
  let normalized = raw.replace(/[ ().-]/g, '').replace(/^00/, '+');
  if (/^\d{9}$/.test(normalized)) normalized = '+351' + normalized;
  requireThat(/^\+[1-9]\d{7,14}$/.test(normalized), 'Indique um telefone válido.', 422, ['phone']);
  return normalized;
}

export const normalizedName = (name: string) => name.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLocaleLowerCase('pt-PT').trim();
