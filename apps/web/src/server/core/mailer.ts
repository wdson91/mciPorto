import { createHash } from 'node:crypto';
import nodemailer from 'nodemailer';
import { eligible } from './notifications';
import { audit } from './sheets';
import type { State, Store } from '../db/mongo';

function parseSender(rawFrom: string, fallbackName = 'MCI Porto'): { email: string; name: string } {
  const match = rawFrom.trim().match(/^(.+?)\s*<([^<>]+)>$/);
  if (match) {
    const name = match[1].trim().replace(/^["']|["']$/g, '') || fallbackName;
    return { name, email: match[2].trim() };
  }
  return { name: process.env.MAIL_FROM_NAME?.trim() || fallbackName, email: rawFrom.trim() };
}

export function isMailConfigured(): boolean {
  const origin = process.env.WEB_ORIGIN || process.env.APP_ORIGIN;
  const hasFrom = Boolean(process.env.MAIL_FROM?.trim());
  const hasBrevo = Boolean(process.env.BREVO_API_KEY?.trim());
  const hasSmtp = Boolean(process.env.SMTP_HOST?.trim());
  return Boolean(origin && hasFrom && (hasBrevo || hasSmtp));
}

function brevoTransport(apiKey: string) {
  return {
    async sendMail(mail: { from?: string; to: string; subject: string; text: string; messageId?: string }) {
      const sender = parseSender(mail.from || process.env.MAIL_FROM || '');
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 15000);
      try {
        const response = await fetch('https://api.brevo.com/v3/smtp/email', {
          method: 'POST',
          headers: {
            'api-key': apiKey,
            'content-type': 'application/json',
            accept: 'application/json',
          },
          body: JSON.stringify({
            sender,
            to: [{ email: mail.to }],
            subject: mail.subject,
            textContent: mail.text,
            headers: mail.messageId ? { 'Message-ID': mail.messageId } : undefined,
          }),
          signal: controller.signal,
        });
        if (!response.ok) {
          const detail = await response.text().catch(() => '');
          const failure: any = new Error(detail || `Brevo HTTP ${response.status}`);
          failure.responseCode = response.status === 429 ? 451 : response.status;
          failure.code = `BREVO_${response.status}`;
          throw failure;
        }
        return { accepted: [mail.to], rejected: [] };
      } finally {
        clearTimeout(timeout);
      }
    },
    close() {},
  };
}

export function transport() {
  const { BREVO_API_KEY, SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASSWORD, MAIL_FROM } = process.env;
  const origin = process.env.WEB_ORIGIN || process.env.APP_ORIGIN;
  if (!MAIL_FROM?.trim() || !origin) return null;
  if (BREVO_API_KEY?.trim()) {
    return brevoTransport(BREVO_API_KEY.trim());
  }
  if (!SMTP_HOST) return null;
  const port = Number(SMTP_PORT || 587);
  return nodemailer.createTransport({
    host: SMTP_HOST,
    port,
    secure: port === 465,
    requireTLS: true,
    auth: SMTP_USER ? { user: SMTP_USER, pass: SMTP_PASSWORD } : undefined,
    connectionTimeout: 10000,
    greetingTimeout: 10000,
    socketTimeout: 30000,
  });
}

export function claim(state: State, now: Date) {
  for (const item of Object.values(state.deliveries)) {
    if (item.status === 'sending' && +now - Date.parse(item.startedAt) > 180000) item.status = 'uncertain';
    if (item.status !== 'queued' || (item.retryAt && item.retryAt > +now)) continue;
    if (item.toEmail) {
      item.status = 'sending';
      item.startedAt = now.toISOString();
      item.attempts++;
      return { id: item.id, email: item.toEmail, subject: item.subject, text: item.text };
    }
    const user = state.users[item.recipient];
    if (!eligible(user) || !item.contactIds.every((id: string) => item.kind === 'retention' ? state.contacts[id]?.status === 'archived' : state.contacts[id]?.status === 'active')) {
      item.status = 'cancelled';
      continue;
    }
    item.status = 'sending';
    item.startedAt = now.toISOString();
    item.attempts++;
    return { id: item.id, email: user.email, subject: undefined, text: undefined };
  }
}

export async function sendNext(store: Pick<Store, 'transaction'>, mailer: any): Promise<boolean> {
  const item = await store.transaction(state => claim(state, new Date()));
  if (!item) return false;
  const { MAIL_FROM } = process.env;
  const origin = process.env.WEB_ORIGIN || process.env.APP_ORIGIN || 'http://localhost:3000';
  const messageId = '<' + createHash('sha256').update(item.id).digest('hex') + '@' + new URL(origin).hostname + '>';
  let transportResult: any;
  let error: any;
  try {
    transportResult = await mailer.sendMail({
      from: MAIL_FROM,
      to: item.email,
      subject: item.subject || 'Tem um aviso no painel',
      text: item.text || ('Consulte os seus avisos após iniciar sessão em ' + origin),
      messageId,
    });
  } catch (failure) {
    error = failure;
  }
  await store.transaction(state => {
    const row = state.deliveries[item.id];
    if (!row || row.status !== 'sending') return;
    if (!error && transportResult?.accepted.length) {
      row.status = 'sent';
      row.sentAt = new Date().toISOString();
      row.messageId = messageId;
      return;
    }
    const definitiveTemporary = [421, 450, 451, 452, 454].includes(error?.responseCode) || ['EDNS', 'ECONNREFUSED'].includes(error?.code);
    const definitiveFailure = error?.responseCode >= 500 || !error;
    row.status = definitiveTemporary && row.attempts < 6 ? 'queued' : definitiveFailure || definitiveTemporary ? 'failed' : 'uncertain';
    row.retryAt = Date.now() + Math.min(3600000, 60000 * 2 ** row.attempts);
    audit(state, null, 'notifications.delivery-' + row.status, null, new Date());
    console.error('Envio de aviso', row.status, error?.responseCode || error?.code || 'rejected');
  });
  return true;
}
