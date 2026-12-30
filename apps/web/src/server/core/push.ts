import { createHash } from 'node:crypto';
import * as webpushModule from 'web-push';

const webpush: typeof webpushModule = (webpushModule as any).default?.generateVAPIDKeys
  ? (webpushModule as any).default
  : webpushModule;
import { lisbonClock, requireThat, shift } from './domain';
import { all, getReport } from './sheets';
import { eligible } from './notifications';
import type { State, Store } from '../db/mongo';

export interface PushPayload {
  title: string;
  body: string;
  url: string;
  tag: string;
  renotify?: boolean;
}

const endpointId = (endpoint: string) => createHash('sha256').update(endpoint).digest('hex');
const civilShort = (iso: string) => iso ? iso.split('-').reverse().slice(0, 2).join('/') : '';

export async function getOrCreateVapidKeys(store: Store): Promise<{ publicKey: string; privateKey: string; subject: string }> {
  const subject = process.env.VAPID_SUBJECT || 'mailto:admin@mciporto.local';
  if (process.env.VAPID_PUBLIC_KEY && process.env.VAPID_PRIVATE_KEY) {
    return { publicKey: process.env.VAPID_PUBLIC_KEY, privateKey: process.env.VAPID_PRIVATE_KEY, subject };
  }
  const existing = await store.read(state => state.settings?.vapid, ['settings']);
  if (existing?.publicKey && existing?.privateKey) {
    return { publicKey: existing.publicKey, privateKey: existing.privateKey, subject };
  }
  return store.transaction(state => {
    if (!state.settings) state.settings = Object.create(null);
    if (state.settings.vapid?.publicKey && state.settings.vapid?.privateKey) {
      return { publicKey: state.settings.vapid.publicKey, privateKey: state.settings.vapid.privateKey, subject };
    }
    const keys = webpush.generateVAPIDKeys();
    state.settings.vapid = { publicKey: keys.publicKey, privateKey: keys.privateKey, createdAt: new Date().toISOString() };
    return { publicKey: keys.publicKey, privateKey: keys.privateKey, subject };
  }, ['settings']);
}

export function saveSubscription(state: State, user: any, body: any, now: Date) {
  const endpoint = body?.endpoint;
  const p256dh = body?.keys?.p256dh;
  const authKey = body?.keys?.auth;
  requireThat(
    typeof endpoint === 'string' && endpoint.startsWith('https://') && endpoint.length <= 2048
    && typeof p256dh === 'string' && p256dh.length > 0 && p256dh.length <= 512
    && typeof authKey === 'string' && authKey.length > 0 && authKey.length <= 256,
    'Subscrição de notificações inválida.',
  );
  const id = endpointId(endpoint);
  state.push_subscriptions[id] = {
    id,
    userId: user.id,
    endpoint,
    keys: { p256dh, auth: authKey },
    createdAt: state.push_subscriptions[id]?.createdAt ?? now.toISOString(),
    updatedAt: now.toISOString(),
  };
  return { subscribed: true };
}

export function removeSubscription(state: State, user: any, body: any) {
  const endpoint = body?.endpoint;
  if (typeof endpoint === 'string' && endpoint) {
    const id = endpointId(endpoint);
    if (state.push_subscriptions[id]?.userId === user.id) delete state.push_subscriptions[id];
  }
  return { unsubscribed: true };
}

async function deliverToSubscriptions(store: Store, subs: any[], payload: PushPayload): Promise<number> {
  if (!subs.length) return 0;
  const keys = await getOrCreateVapidKeys(store);
  webpush.setVapidDetails(keys.subject, keys.publicKey, keys.privateKey);
  const json = JSON.stringify(payload);
  const expiredIds: string[] = [];
  let sent = 0;

  await Promise.all(subs.map(async sub => {
    try {
      await webpush.sendNotification({ endpoint: sub.endpoint, keys: sub.keys }, json);
      sent++;
    } catch (error: any) {
      if (error?.statusCode === 404 || error?.statusCode === 410) {
        expiredIds.push(sub.id);
      } else {
        console.error('Falha ao enviar push', error?.statusCode || error?.code || error?.message);
      }
    }
  }));

  if (expiredIds.length) {
    await store.transaction(state => {
      for (const id of expiredIds) delete state.push_subscriptions[id];
    }, ['push_subscriptions']);
  }

  return sent;
}

export async function sendPushToUser(store: Store, userId: string, payload: PushPayload): Promise<number> {
  const subs = await store.read(
    state => all(state.push_subscriptions).filter(item => item.userId === userId),
    ['push_subscriptions'],
  );
  return deliverToSubscriptions(store, subs, payload);
}

function deliveryToPayload(state: State, item: any): PushPayload {
  const names = (item.contactIds ?? []).map((id: string) => state.contacts[id]?.name).filter(Boolean);
  if (item.kind === 'birth') {
    return {
      title: 'Aniversário hoje',
      body: names.length ? `Parabéns a ${names.join(' e ')}!` : 'Há um aniversário para consultar.',
      url: '/?view=birthdays',
      tag: 'mci-birth-' + item.due,
    };
  }
  if (item.kind === 'wedding') {
    return {
      title: 'Aniversário de casamento',
      body: names.length ? `Hoje celebra-se o casamento de ${names.join(' e ')}.` : 'Há um aniversário de casamento hoje.',
      url: '/?view=birthdays',
      tag: 'mci-wedding-' + item.due,
    };
  }
  if (item.kind === 'weekly' || item.kind === 'monthly') {
    const count = item.entries?.length ?? names.length;
    return {
      title: item.kind === 'weekly' ? 'Aniversários da semana' : 'Aniversários do mês',
      body: count ? `Há ${count} celebração(ões) para rever na agenda.` : 'Consulte o resumo de aniversários.',
      url: '/?view=birthdays',
      tag: 'mci-digest-' + item.kind + '-' + item.due,
    };
  }
  return {
    title: 'Aviso MCI Porto',
    body: names.length ? `Rever contacto: ${names.join(' e ')}.` : 'Tem um novo aviso na aplicação.',
    url: '/?view=notices',
    tag: 'mci-notice-' + item.id,
  };
}

export async function dispatchScheduledPushes(store: Store, now = new Date()): Promise<number> {
  const hasSubs = await store.read(state => Object.keys(state.push_subscriptions).length > 0, ['push_subscriptions']);
  if (!hasSubs) return 0;

  let totalSent = 0;

  // 1) Push newly generated inApp deliveries once each
  const pending = await store.transaction(state => {
    const jobs: Array<{ userId: string; payload: PushPayload }> = [];
    for (const item of all(state.deliveries)) {
      if (item.channel !== 'inApp' || item.status !== 'available' || item.pushedAt) continue;
      const user = state.users[item.recipient];
      if (!eligible(user)) continue;
      const hasSub = all(state.push_subscriptions).some(sub => sub.userId === item.recipient);
      item.pushedAt = now.toISOString();
      if (hasSub) jobs.push({ userId: item.recipient, payload: deliveryToPayload(state, item) });
    }
    return jobs;
  }, ['users', 'contacts', 'deliveries', 'push_subscriptions']);

  for (const job of pending) {
    totalSent += await sendPushToUser(store, job.userId, job.payload);
  }

  // 2) Push weekly form submission reminders (Sunday >= 18:00 or Monday >= 09:00 Lisbon time)
  const clock = lisbonClock(now);
  const weekday = new Date(clock.date + 'T00:00:00Z').getUTCDay();
  const isSundayTrigger = weekday === 0 && clock.time >= '18:00';
  const isMondayTrigger = weekday === 1 && clock.time >= '09:00';

  if (isSundayTrigger || isMondayTrigger) {
    const targetDay = isMondayTrigger ? shift(clock.date, -7) : clock.date;
    const weeklyJob = await store.transaction(state => {
      const report = getReport(state, 'weekly', targetDay);
      const taskKey = `push-weekly:${report.start}:${clock.date}`;
      if (state.tasks[taskKey]) return null;
      if (report.submission && !report.needsReview) return null;

      const recipients = all(state.users)
        .filter(user => user.active && ['admin', 'secretary'].includes(user.role))
        .map(user => user.id);
      if (!recipients.length) return null;

      state.tasks[taskKey] = { at: now.toISOString(), start: report.start };
      const body = report.needsReview
        ? `O relatório da semana ${civilShort(report.start)}–${civilShort(report.end)} mudou após o envio. Reveja e reenvie.`
        : `Hora de enviar o formulário semanal (${civilShort(report.start)}–${civilShort(report.end)}) à sede.`;

      return {
        recipients,
        payload: {
          title: report.needsReview ? 'Formulário semanal alterado' : 'Enviar formulário semanal',
          body,
          url: '/?view=reports',
          tag: 'mci-weekly-form-' + report.start,
          renotify: true,
        } satisfies PushPayload,
      };
    }, ['users', 'services', 'events', 'submissions', 'settings', 'tasks']);

    if (weeklyJob) {
      for (const userId of weeklyJob.recipients) {
        totalSent += await sendPushToUser(store, userId, weeklyJob.payload);
      }
    }
  }

  return totalSent;
}
