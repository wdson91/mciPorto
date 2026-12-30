import { randomUUID } from 'node:crypto';
import { email as validateEmail, lisbonClock, requireThat, shift, text } from './domain';
import { all, audit, getReport, settings } from './sheets';
import { birthdays } from './contacts';
import type { State } from '../db/mongo';

export type AlertTopic = 'birthdays' | 'people' | 'forms';

export interface EmailAlertRecipient {
  id: string;
  label: string;
  email: string;
  enabled: boolean;
  topics: AlertTopic[];
  time: string;
}

const VALID_TOPICS: AlertTopic[] = ['birthdays', 'people', 'forms'];
const civil = (iso: string) => iso ? iso.split('-').reverse().join('/') : '';
const civilShort = (iso: string) => iso ? iso.split('-').reverse().slice(0, 2).join('/') : '';

export function listEmailAlerts(state: State): EmailAlertRecipient[] {
  const saved = state.settings.emailAlerts;
  if (Array.isArray(saved)) return saved;
  if (Array.isArray(saved?.items)) return saved.items;
  return [];
}

export function saveEmailAlerts(state: State, user: any, body: any, now: Date): EmailAlertRecipient[] {
  requireThat(Array.isArray(body?.recipients) && body.recipients.length <= 30, 'Indique até 30 destinatários.');
  const existing = new Set(listEmailAlerts(state).map(item => item.id));
  const items: EmailAlertRecipient[] = [];

  for (const raw of body.recipients) {
    requireThat(raw && typeof raw === 'object', 'Destinatário inválido.');
    const label = text(raw.label, 'label', 80);
    const mail = validateEmail(raw.email, false);
    const time = typeof raw.time === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(raw.time) ? raw.time : '';
    requireThat(Boolean(time), 'Indique uma hora válida em HH:MM.', 422, ['time']);
    requireThat(
      Array.isArray(raw.topics) && raw.topics.length > 0 && raw.topics.every((t: any) => VALID_TOPICS.includes(t)),
      'Escolha pelo menos um tipo de alerta.',
      422,
      ['topics'],
    );
    const id = typeof raw.id === 'string' && existing.has(raw.id) ? raw.id : randomUUID();
    items.push({
      id,
      label,
      email: mail,
      enabled: raw.enabled !== false,
      topics: [...new Set(raw.topics)] as AlertTopic[],
      time,
    });
  }

  state.settings.emailAlerts = { items, updatedAt: now.toISOString() };
  audit(state, user, 'email-alerts.update', null, now);
  return items;
}

export function buildAlertEmail(
  state: State,
  recipient: { label?: string; topics: AlertTopic[] },
  now = new Date(),
  origin = process.env.WEB_ORIGIN || process.env.APP_ORIGIN || 'http://localhost:3000',
): { subject: string; text: string } | null {
  const clock = lisbonClock(now);
  const today = clock.date;
  const weekday = new Date(today + 'T00:00:00Z').getUTCDay();
  const church = settings(state).church || 'MCI Porto';
  const sections: string[] = [];

  if (recipient.topics.includes('birthdays')) {
    const end = shift(today, 3);
    const months = [...new Set([today.slice(0, 7), end.slice(0, 7)])];
    const allRows = months.flatMap(month => birthdays(state, month));
    const todayRows = allRows.filter(row => row.date === today);
    const upcomingRows = allRows.filter(row => row.date > today && row.date <= end);
    const lines: string[] = [];
    for (const row of todayRows) {
      lines.push(`- Hoje (${civilShort(row.date)}): ${row.names.join(' e ')} (${row.type === 'wedding' ? 'Casamento' : 'Aniversário'})`);
    }
    for (const row of upcomingRows) {
      lines.push(`- ${civilShort(row.date)}: ${row.names.join(' e ')} (${row.type === 'wedding' ? 'Casamento' : 'Aniversário'})`);
    }
    if (lines.length) sections.push(`Aniversários e celebrações:\n${lines.join('\n')}`);
  }

  if (recipient.topics.includes('people')) {
    const pendingWelcomes = all(state.welcomes).filter(item => item.status === 'pending').length;
    const retentionSoon = all(state.contacts).filter(
      item => item.status === 'archived' && item.deleteOn && item.deleteOn <= shift(today, 30),
    ).length;
    const lines: string[] = [];
    if (pendingWelcomes > 0) {
      lines.push(`- ${pendingWelcomes} pedido(s) de acolhimento por concluir`);
    }
    if (retentionSoon > 0) {
      lines.push(`- ${retentionSoon} contacto(s) arquivado(s) com eliminação prevista nos próximos 30 dias`);
    }
    if (lines.length) sections.push(`Pessoas e acolhimento:\n${lines.join('\n')}`);
  }

  if (recipient.topics.includes('forms')) {
    const lines: string[] = [];
    const candidates: Array<{ day: string; isPrevious: boolean }> = [];
    if (weekday >= 1 && weekday <= 3) candidates.push({ day: shift(today, -7), isPrevious: true });
    candidates.push({ day: today, isPrevious: false });

    for (const { day, isPrevious } of candidates) {
      const rep = getReport(state, 'weekly', day);
      if (rep.needsReview) {
        lines.push(`- Formulário semanal (${civil(rep.start)} a ${civil(rep.end)}) mudou após envio — rever e reenviar`);
        break;
      }
      if (!rep.submission && (isPrevious || rep.services > 0 || (weekday === 0 && clock.time >= '12:00'))) {
        lines.push(`- Formulário semanal (${civil(rep.start)} a ${civil(rep.end)}) pendente de envio à sede`);
        break;
      }
    }

    const pendingServices = all(state.services).filter(item => item.status === 'pending').length;
    const pendingEvents = all(state.events).filter(item => item.status === 'pending').length;
    if (pendingServices > 0) lines.push(`- ${pendingServices} ficha(s) de culto a aguardar validação`);
    if (pendingEvents > 0) lines.push(`- ${pendingEvents} ficha(s) de evento a aguardar validação`);
    if (lines.length) sections.push(`Formulários e fichas pendentes:\n${lines.join('\n')}`);
  }

  if (!sections.length) return null;

  const greeting = recipient.label ? `Olá, ${recipient.label}.` : 'Olá.';
  return {
    subject: `[${church}] Resumo de pendências — ${civil(today)}`,
    text: [
      greeting,
      '',
      `Eis o resumo de pendências de ${civil(today)}:`,
      '',
      sections.join('\n\n'),
      '',
      `Aceda ao painel: ${origin}`,
    ].join('\n'),
  };
}

export function scheduleEmailAlerts(
  state: State,
  now = new Date(),
  options: { origin?: string; forceNow?: boolean } = {},
): number {
  const clock = lisbonClock(now);
  const recipients = listEmailAlerts(state);
  if (!recipients.length) return 0;

  let queued = 0;
  for (const recipient of recipients) {
    if (!recipient.enabled) continue;
    if (!options.forceNow && recipient.time > clock.time) continue;
    const id = options.forceNow
      ? `alert:${recipient.id}:${clock.date}:${randomUUID().slice(0, 8)}`
      : `alert:${recipient.id}:${clock.date}`;
    if (state.deliveries[id]) continue;

    const emailData = buildAlertEmail(state, recipient, now, options.origin);
    if (!emailData) continue;

    state.deliveries[id] = {
      id,
      recipient: null,
      toEmail: recipient.email,
      channel: 'email',
      kind: 'alert_digest',
      subject: emailData.subject,
      text: emailData.text,
      occurrence: id,
      due: clock.date,
      contactIds: [],
      at: now.toISOString(),
      status: 'queued',
      attempts: 0,
    };
    queued++;
  }
  return queued;
}
