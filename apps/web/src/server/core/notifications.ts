import { randomUUID } from 'node:crypto';
import { requireThat, integer, lisbonClock, shift } from './domain';
import { all, lookup, audit } from './sheets';
import { birthdays, eraseContact } from './contacts';
import { scheduleEmailAlerts } from './email-alerts';
import type { State } from '../db/mongo';

export const eligible = (user: any) => user?.active && ['admin', 'secretary', 'pastor'].includes(user.role);

export function rules(state: State, user: any, body: any, now: Date) {
  requireThat(Array.isArray(body.rules) && body.rules.length <= 24, 'Indique até 24 regras.');
  const next: Record<string, any> = Object.create(null);
  for (const rule of body.rules) {
    requireThat(
      rule && ['birth', 'wedding', 'both'].includes(rule.type) && ['monthly', 'weekly', 'daily', 'advance'].includes(rule.frequency)
      && typeof rule.time === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(rule.time),
      'Configuração de aviso inválida.',
    );
    requireThat(Array.isArray(rule.recipients) && rule.recipients.length > 0 && rule.recipients.every((id: string) => eligible(state.users[id])), 'Escolha destinatários autorizados.');
    requireThat(Array.isArray(rule.channels) && rule.channels.length > 0 && rule.channels.every((channel: string) => ['inApp', 'email'].includes(channel)), 'Escolha canais válidos.');
    const id = rule.id && Object.hasOwn(state.rules, rule.id) ? rule.id : randomUUID();
    next[id] = {
      id, type: rule.type, frequency: rule.frequency, time: rule.time, recipients: [...new Set(rule.recipients)],
      channels: [...new Set(rule.channels)], enabled: rule.enabled === true, days: rule.frequency === 'advance' ? integer(rule.days, 'days', 1, 60) : 0,
    };
  }
  state.rules = next;
  for (const item of all(state.deliveries)) {
    if (item.status !== 'queued' || !item.ruleIds?.length) continue;
    const stillEnabled = item.ruleIds.some((id: string) => next[id]?.enabled && next[id].recipients.includes(item.recipient) && next[id].channels.includes(item.channel));
    if (!stillEnabled) item.status = 'cancelled';
  }
  audit(state, user, 'notification-rules.update', null, now);
  return all(next);
}

function enqueue(state: State, { recipient, channel, occurrence, due, contactIds, kind, ruleId, at, entries }: any) {
  const id = [recipient, channel, occurrence].join(':');
  const current = state.deliveries[id];
  if (current) {
    if (ruleId && current.ruleIds && !current.ruleIds.includes(ruleId)) current.ruleIds.push(ruleId);
    if (entries && current.at === at && ['available', 'queued'].includes(current.status)) {
      const byId = new Map<string, any>(current.entries.map((item: any) => [item.id, item]));
      for (const entry of entries) byId.set(entry.id, entry);
      current.entries = [...byId.values()];
      current.contactIds = [...new Set(current.entries.flatMap((item: any) => item.contactIds))];
    }
    return;
  }
  state.deliveries[id] = {
    id, recipient, channel, occurrence, due, contactIds, kind, at,
    ...(entries ? { entries } : {}), ruleIds: ruleId ? [ruleId] : [], status: channel === 'inApp' ? 'available' : 'queued', attempts: 0,
  };
}

function scheduleDay(state: State, date: string, time: string, now: Date) {
  const at = now.toISOString();
  for (const rule of all(state.rules)) {
    if (!rule.enabled || rule.time > time) continue;
    if (rule.frequency === 'monthly' && !date.endsWith('-01')) continue;
    if (rule.frequency === 'weekly' && new Date(date).getUTCDay() !== 1) continue;
    const start = rule.frequency === 'advance' ? shift(date, rule.days) : date;
    let end = rule.frequency === 'weekly' ? shift(start, 6) : start;
    if (rule.frequency === 'monthly') end = new Date(Date.UTC(+start.slice(0, 4), +start.slice(5, 7), 0)).toISOString().slice(0, 10);
    const occurrenceRows = [...new Set([start.slice(0, 7), end.slice(0, 7)])].flatMap(month => birthdays(state, month))
      .filter(row => row.date >= start && row.date <= end && [row.type, 'both'].includes(rule.type))
      .filter(row => row.contactIds.every((id: string) => {
        const contact = state.contacts[id];
        return (contact.remindersFrom || (contact.createdAt ? lisbonClock(new Date(contact.createdAt)).date : date)) <= date;
      }))
      .filter(row => row.type !== 'wedding' || !state.relationships[row.id].createdAt
        || lisbonClock(new Date(state.relationships[row.id].createdAt)).date <= date);
    if (!occurrenceRows.length) continue;
    for (const recipient of rule.recipients.filter((id: string) => eligible(state.users[id]))) {
      for (const channel of rule.channels) {
        if (['weekly', 'monthly'].includes(rule.frequency)) {
          const entries = occurrenceRows.map(({ id, type, date: rowDate, contactIds }) => ({ id, type, date: rowDate, contactIds }));
          enqueue(state, {
            recipient, channel, occurrence: [rule.frequency, date, rule.time].join(':'),
            due: date, contactIds: [...new Set(entries.flatMap(item => item.contactIds))], kind: rule.frequency, at, ruleId: rule.id, entries,
          });
          continue;
        }
        for (const item of occurrenceRows) {
          enqueue(state, {
            recipient, channel, occurrence: [rule.frequency, date, item.id, item.date].join(':'),
            due: date, contactIds: item.contactIds, kind: item.type, at, ruleId: rule.id,
          });
        }
      }
    }
  }
}

export function maintenance(state: State, now: Date) {
  const clock = lisbonClock(now);
  const previous = state.tasks.scheduler;
  const oldest = shift(clock.date, -7);
  let day = previous?.date >= oldest && previous.date <= clock.date ? previous.date : clock.date;
  for (;;) {
    scheduleDay(state, day, day === clock.date ? clock.time : '23:59', now);
    if (day === clock.date) break;
    day = shift(day, 1);
  }
  state.tasks.scheduler = { date: clock.date };
  for (const contact of all(state.contacts)) {
    if (contact.status !== 'archived') continue;
    if (contact.deleteOn <= clock.date) {
      eraseContact(state, contact.id, now);
      audit(state, null, 'contacts.retention-delete', contact.id, now);
      continue;
    }
    if (clock.date >= shift(contact.deleteOn, -30)) {
      for (const user of all(state.users).filter(item => eligible(item) && item.role === 'admin')) {
        for (const channel of ['inApp', 'email']) {
          enqueue(state, {
            recipient: user.id, channel, occurrence: ['retention', contact.id, contact.deleteOn].join(':'),
            due: clock.date, at: now.toISOString(), contactIds: [contact.id], kind: 'retention',
          });
        }
      }
    }
  }
  for (const batch of all(state.imports)) {
    if (batch.status === 'preview' && +now - Date.parse(batch.at) >= 7 * 86400000) {
      batch.status = 'expired';
      delete batch.rows;
    }
  }
  for (const [id, row] of Object.entries(state.welcomes)) if (row.status === 'pending' && +now - Date.parse(row.at) >= 30 * 86400000) delete state.welcomes[id];
  for (const [id, row] of Object.entries(state.replays)) if (+now - Date.parse(row.at) >= 7 * 86400000) delete state.replays[id];
  for (const collection of ['sessions', 'invitations', 'limits'] as const) {
    for (const [id, row] of Object.entries(state[collection])) {
      if (row.expires <= +now) delete state[collection][id];
    }
  }
  scheduleEmailAlerts(state, now);
}

export function notifications(state: State, user: any, verb: string, params: any, now: Date) {
  if (verb === 'read') {
    const item = lookup(state.deliveries, params.id);
    requireThat(item.recipient === user.id && item.channel === 'inApp', 'Acesso proibido.', 403);
    item.readAt = now.toISOString();
    return { read: true };
  }
  return all(state.deliveries)
    .filter(item => item.recipient === user.id && item.status === 'available' && item.channel === 'inApp')
    .sort((a, b) => b.at.localeCompare(a.at))
    .slice(0, 100)
    .map(item => ({
      id: item.id, kind: item.kind, at: item.at, readAt: item.readAt,
      names: item.contactIds.map((id: string) => state.contacts[id]?.name).filter(Boolean),
      entries: item.entries?.map((entry: any) => ({
        type: entry.type, date: entry.date,
        names: entry.contactIds.map((id: string) => state.contacts[id]?.name).filter(Boolean),
      })),
    }));
}
