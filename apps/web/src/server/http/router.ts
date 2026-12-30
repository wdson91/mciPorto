import { randomUUID } from 'node:crypto';
import { database, type CollectionName } from '../db/mongo';
import { auth, reauthenticate, secretKey, session, throttle, ttl } from '../core/auth';
import { RuleError, requireThat } from '../core/domain';
import { render } from '../core/exports';
import { maxFile, parseWorkbook } from '../core/imports';
import { can, operate } from '../core/operations';
import { buildTodayReminders } from '../core/reminders';
import { getOrCreateVapidKeys, removeSubscription, saveSubscription, sendPushToUser } from '../core/push';
import { buildAlertEmail, listEmailAlerts, saveEmailAlerts, scheduleEmailAlerts } from '../core/email-alerts';
import { isMailConfigured, sendNext, transport } from '../core/mailer';

type RouteDef = readonly [string, string, string];

const routes: RouteDef[] = [
  ['POST', 'auth/enroll', 'auth.enroll'],
  ['POST', 'auth/login', 'auth.login'],
  ['POST', 'auth/logout', 'auth.logout'],
  ['POST', 'auth/logout-all', 'auth.logout-all'],
  ['POST', 'auth/password', 'auth.password'],
  ['GET', 'me', 'me'],
  ['GET', 'users', 'users.list'],
  ['POST', 'users', 'users.create'],
  ['POST', 'users/invitations', 'users.invite'],
  ['PATCH', 'users/:id', 'users.update'],
  ['POST', 'users/:id/reset-password', 'users.reset-password'],
  ['POST', 'users/:id/recovery', 'users.recover'],
  ['POST', 'contacts/search', 'contacts.search'],
  ['POST', 'contacts', 'contacts.create'],
  ['GET', 'contacts/:id', 'contacts.get'],
  ['PATCH', 'contacts/:id', 'contacts.update'],
  ['POST', 'contacts/:id/archive', 'contacts.archive'],
  ['POST', 'contacts/:id/reactivate', 'contacts.reactivate'],
  ['POST', 'contacts/:id/withdraw', 'contacts.withdraw'],
  ['DELETE', 'contacts/:id', 'contacts.delete'],
  ['POST', 'relationships', 'relationships.create'],
  ['DELETE', 'relationships/:id', 'relationships.delete'],
  ['GET', 'welcomes', 'welcomes.list'],
  ['GET', 'welcomes/notice', 'welcomes.notice'],
  ['POST', 'welcomes', 'welcomes.create'],
  ['POST', 'welcomes/:id/complete', 'welcomes.complete'],
  ['POST', 'welcomes/:id/discard', 'welcomes.discard'],
  ['GET', 'events/options', 'events.options'],
  ...['services', 'events'].flatMap(kind => [
    ['GET', kind, kind + '.list'] as const,
    ['POST', kind, kind + '.create'] as const,
    ['GET', kind + '/:id', kind + '.get'] as const,
    ['PATCH', kind + '/:id', kind + '.update'] as const,
    ['DELETE', kind + '/:id', kind + '.delete'] as const,
    ['POST', kind + '/:id/submit', kind + '.submit'] as const,
    ['POST', kind + '/:id/return', kind + '.return'] as const,
    ['POST', kind + '/:id/approve', kind + '.approve'] as const,
  ]),
  ['GET', 'reports/weekly', 'reports.weekly'],
  ['GET', 'reports/monthly', 'reports.monthly'],
  ['GET', 'reports/annual', 'reports.annual'],
  ['POST', 'reports/weekly/submitted', 'reports.submitted'],
  ['GET', 'reports/weekly/submissions', 'reports.submissions'],
  ['POST', 'months/:month/close', 'months.close'],
  ['POST', 'months/:month/reopen', 'months.reopen'],
  ['GET', 'months/:month/versions', 'months.versions'],
  ['POST', 'exports', 'exports'],
  ['GET', 'birthdays', 'birthdays'],
  ['GET', 'birthdays/message', 'birthdays.message'],
  ['GET', 'notification-rules', 'rules.list'],
  ['PUT', 'notification-rules', 'rules.update'],
  ['GET', 'notifications', 'notifications.list'],
  ['POST', 'notifications/:id/read', 'notifications.read'],
  ['GET', 'imports', 'imports.list'],
  ['POST', 'imports', 'imports.create'],
  ['GET', 'imports/:id', 'imports.get'],
  ['POST', 'imports/:id/commit', 'imports.commit'],
  ['POST', 'imports/:id/refresh', 'imports.refresh'],
  ['GET', 'audit', 'audit'],
  ['GET', 'settings', 'settings.get'],
  ['PUT', 'settings', 'settings.update'],
  ['GET', 'tasks', 'tasks'],
  ['GET', 'reminders/today', 'reminders.today'],
  ['GET', 'push/public-key', 'push.key'],
  ['POST', 'push/subscribe', 'push.subscribe'],
  ['POST', 'push/unsubscribe', 'push.unsubscribe'],
  ['POST', 'push/test', 'push.test'],
  ['GET', 'email-alerts', 'email-alerts.list'],
  ['PUT', 'email-alerts', 'email-alerts.update'],
  ['POST', 'email-alerts/preview', 'email-alerts.preview'],
  ['POST', 'email-alerts/send-now', 'email-alerts.send'],
];

const createActions = new Set(['users.create', 'users.invite', 'contacts.create', 'relationships.create', 'services.create', 'events.create', 'welcomes.create']);
const responseStatus = (action: string) => action === 'imports.create' ? 202 : createActions.has(action) ? 201 : 200;

const readScopes: Record<string, readonly CollectionName[]> = {
  me: ['users', 'sessions'],
  'users.list': ['users', 'sessions'],
  'contacts.search': ['users', 'sessions', 'contacts'],
  'contacts.get': ['users', 'sessions', 'contacts', 'relationships'],
  'welcomes.list': ['users', 'sessions', 'welcomes'],
  'welcomes.notice': ['users', 'sessions', 'settings'],
  'events.options': ['users', 'sessions'],
  'services.list': ['users', 'sessions', 'services'],
  'services.get': ['users', 'sessions', 'services'],
  'events.list': ['users', 'sessions', 'events'],
  'events.get': ['users', 'sessions', 'events'],
  'reports.weekly': ['users', 'sessions', 'services', 'events', 'submissions', 'settings'],
  'reports.monthly': ['users', 'sessions', 'services', 'events', 'months', 'settings'],
  'reports.annual': ['users', 'sessions', 'services', 'events', 'months', 'settings'],
  'reports.submissions': ['users', 'sessions', 'submissions'],
  'months.versions': ['users', 'sessions', 'months'],
  birthdays: ['users', 'sessions', 'contacts', 'relationships'],
  'birthdays.message': ['users', 'sessions', 'settings'],
  'rules.list': ['users', 'sessions', 'rules'],
  'notifications.list': ['users', 'sessions', 'deliveries', 'contacts'],
  'imports.list': ['users', 'sessions', 'imports'],
  'imports.get': ['users', 'sessions', 'imports'],
  audit: ['users', 'sessions', 'audit'],
  'settings.get': ['users', 'sessions', 'settings'],
  tasks: ['users', 'sessions', 'deliveries', 'tasks'],
  'reminders.today': ['users', 'sessions', 'contacts', 'relationships', 'services', 'events', 'submissions', 'settings', 'deliveries'],
  'push.key': ['users', 'sessions'],
  'email-alerts.list': ['users', 'sessions', 'settings'],
  'email-alerts.preview': ['users', 'sessions', 'contacts', 'relationships', 'welcomes', 'services', 'events', 'submissions', 'settings'],
};

const writeScopes: Record<string, readonly CollectionName[]> = {
  'auth.enroll': ['users', 'sessions', 'invitations', 'limits', 'audit'],
  'auth.login': ['users', 'sessions', 'limits'],
  'auth.logout': ['users', 'sessions'],
  'auth.logout-all': ['users', 'sessions'],
  'auth.password': ['users', 'sessions', 'limits', 'audit'],
  'users.create': ['users', 'sessions', 'invitations', 'audit'],
  'users.invite': ['users', 'sessions', 'invitations', 'audit'],
  'users.update': ['users', 'sessions', 'audit'],
  'users.reset-password': ['users', 'sessions', 'limits', 'audit'],
  'users.recover': ['users', 'sessions', 'invitations', 'limits', 'audit'],
  'contacts.create': ['users', 'sessions', 'contacts', 'audit'],
  'contacts.update': ['users', 'sessions', 'contacts', 'audit'],
  'contacts.archive': ['users', 'sessions', 'contacts', 'deliveries', 'audit'],
  'contacts.reactivate': ['users', 'sessions', 'contacts', 'audit'],
  'contacts.withdraw': ['users', 'sessions', 'contacts', 'deliveries', 'audit'],
  'contacts.delete': ['users', 'sessions', 'contacts', 'relationships', 'welcomes', 'imports', 'deliveries', 'deletions', 'limits', 'audit'],
  'relationships.create': ['users', 'sessions', 'contacts', 'relationships', 'audit'],
  'relationships.delete': ['users', 'sessions', 'relationships', 'audit'],
  'welcomes.create': ['users', 'sessions', 'welcomes', 'settings', 'audit'],
  'welcomes.complete': ['users', 'sessions', 'welcomes', 'contacts', 'audit'],
  'welcomes.discard': ['users', 'sessions', 'welcomes', 'audit'],
  'services.create': ['users', 'sessions', 'services', 'months', 'replays', 'audit'],
  'services.update': ['users', 'sessions', 'services', 'months', 'replays', 'audit'],
  'services.submit': ['users', 'sessions', 'services', 'months', 'replays', 'audit'],
  'services.return': ['users', 'sessions', 'services', 'months', 'replays', 'audit'],
  'services.approve': ['users', 'sessions', 'services', 'months', 'replays', 'audit'],
  'services.delete': ['users', 'sessions', 'services', 'months', 'audit'],
  'events.create': ['users', 'sessions', 'events', 'months', 'replays', 'audit'],
  'events.update': ['users', 'sessions', 'events', 'months', 'replays', 'audit'],
  'events.submit': ['users', 'sessions', 'events', 'months', 'replays', 'audit'],
  'events.return': ['users', 'sessions', 'events', 'months', 'replays', 'audit'],
  'events.approve': ['users', 'sessions', 'events', 'months', 'replays', 'audit'],
  'events.delete': ['users', 'sessions', 'events', 'months', 'audit'],
  'reports.submitted': ['users', 'sessions', 'services', 'events', 'submissions', 'settings', 'audit'],
  'months.close': ['users', 'sessions', 'services', 'events', 'months', 'settings', 'audit'],
  'months.reopen': ['users', 'sessions', 'months', 'audit'],
  exports: ['users', 'sessions', 'contacts', 'services', 'events', 'months', 'submissions', 'settings', 'limits', 'audit'],
  'rules.update': ['users', 'sessions', 'rules', 'deliveries', 'audit'],
  'notifications.read': ['users', 'sessions', 'deliveries'],
  'imports.create': ['users', 'sessions', 'imports', 'services', 'contacts', 'months', 'audit'],
  'imports.commit': ['users', 'sessions', 'imports', 'services', 'contacts', 'months', 'audit'],
  'imports.refresh': ['users', 'sessions', 'imports', 'services', 'contacts', 'months'],
  'settings.update': ['users', 'sessions', 'settings', 'audit'],
  'push.subscribe': ['users', 'sessions', 'push_subscriptions'],
  'push.unsubscribe': ['users', 'sessions', 'push_subscriptions'],
  'push.test': ['users', 'sessions', 'push_subscriptions'],
  'email-alerts.update': ['users', 'sessions', 'settings', 'audit'],
  'email-alerts.send': ['users', 'sessions', 'contacts', 'relationships', 'welcomes', 'services', 'events', 'submissions', 'settings', 'deliveries', 'audit'],
};

const compiledRoutes = routes.map(([method, pattern, action]) => {
  const paramNames: string[] = [];
  const regexBody = pattern.split('/').map(segment => {
    if (segment.startsWith(':')) {
      paramNames.push(segment.slice(1));
      return '([^/]+)';
    }
    return segment.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  }).join('/');
  return { method, action, paramNames, regex: new RegExp(`^${regexBody}$`) };
});

function matchRoute(method: string, path: string): { action: string; params: Record<string, string> } | null {
  for (const route of compiledRoutes) {
    if (route.method !== method) continue;
    const match = route.regex.exec(path);
    if (!match) continue;
    const params: Record<string, string> = {};
    route.paramNames.forEach((name, idx) => {
      params[name] = decodeURIComponent(match[idx + 1]);
    });
    return { action: route.action, params };
  }
  return null;
}

function readCookie(header: string | null, name: string): string | undefined {
  if (!header) return undefined;
  for (const part of header.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const key = part.slice(0, idx).trim();
    if (key === name) return decodeURIComponent(part.slice(idx + 1).trim());
  }
  return undefined;
}

function formatCookie(name: string, value: string, maxAgeSeconds: number, secure: boolean) {
  return [
    `${name}=${encodeURIComponent(value)}`,
    'Path=/',
    `Max-Age=${maxAgeSeconds}`,
    'HttpOnly',
    'SameSite=Strict',
    ...(secure ? ['Secure'] : []),
  ].join('; ');
}

function baseHeaders(extra?: Record<string, string>) {
  return {
    'Cache-Control': 'private, no-store',
    'Referrer-Policy': 'no-referrer',
    ...extra,
  };
}

function jsonResponse(body: any, status = 200, extraHeaders?: Record<string, string>) {
  return new Response(JSON.stringify(body), {
    status,
    headers: baseHeaders({ 'Content-Type': 'application/json; charset=utf-8', ...extraHeaders }),
  });
}

function errorResponse(error: any) {
  const status = error instanceof RuleError ? error.status : 500;
  const requestId = randomUUID();
  if (status >= 500) console.error('Falha interna', requestId, error?.code ?? error?.constructor?.name, error?.message ?? '');
  const defaults: Record<number, string> = {
    400: 'Pedido inválido.',
    404: 'Recurso não encontrado.',
    413: 'O pedido excede o limite.',
  };
  return jsonResponse({
    code: String(status),
    message: error instanceof RuleError ? error.message : defaults[status] ?? 'Não foi possível concluir o pedido.',
    fields: error instanceof RuleError ? error.fields : [],
    requestId,
  }, status);
}

function allowedOrigins(req: Request): Set<string> {
  const origins = new Set<string>();
  try {
    origins.add(new URL(req.url).origin);
  } catch {
    // ignore invalid URL
  }
  if (process.env.WEB_ORIGIN) origins.add(process.env.WEB_ORIGIN.replace(/\/$/, ''));
  if (process.env.APP_ORIGIN) origins.add(process.env.APP_ORIGIN.replace(/\/$/, ''));
  if (process.env.VERCEL_URL) origins.add(`https://${process.env.VERCEL_URL}`);
  return origins;
}

export async function dispatchApi(req: Request, pathSegments: string[]): Promise<Response> {
  try {
    secretKey();
    const method = req.method.toUpperCase();
    const url = new URL(req.url);
    const relativePath = pathSegments.join('/');

    if (!['GET', 'HEAD', 'OPTIONS'].includes(method)) {
      const origin = req.headers.get('origin');
      const allowed = allowedOrigins(req);
      if (!origin || !allowed.has(origin) || req.headers.get('x-mci-request') !== '1') {
        return jsonResponse({
          code: 'origin',
          message: 'Origem do pedido não autorizada.',
          fields: [],
          requestId: randomUUID(),
        }, 403);
      }
    }

    const matched = matchRoute(method, relativePath);
    if (!matched) {
      throw new RuleError(404, 'Recurso não encontrado.');
    }

    const { action, params } = matched;
    const isProduction = process.env.NODE_ENV === 'production';
    const isHttps = url.protocol === 'https:' || req.headers.get('x-forwarded-proto') === 'https';
    const secureCookie = isProduction && isHttps;
    const cookieName = secureCookie ? '__Host-mci_session' : 'mci_session';
    const cookie = readCookie(req.headers.get('cookie'), cookieName);
    const ip = req.headers.get('x-forwarded-for')?.split(',')[0]?.trim()
      || req.headers.get('x-real-ip')
      || '127.0.0.1';
    const now = new Date();
    const store = database();

    let body: any = {};
    let imported: any;

    if (action === 'imports.create') {
      await store.transaction(state => {
        const user = session(state, cookie, now);
        requireThat(can(user, action), 'Não tem permissão para esta ação.', 403);
        throttle(state, 'import:' + user.id, now, 12, 3600000);
      }, ['users', 'sessions', 'limits']);
      const form = await req.formData();
      const kind = String(form.get('kind') ?? '');
      const file = form.get('file');
      requireThat(file && typeof file === 'object' && 'arrayBuffer' in file, 'Selecione um ficheiro do formato indicado.');
      const filename = String((file as File).name || '').toLowerCase();
      const extension = kind === 'contacts' ? '.xlsm' : '.xlsx';
      requireThat(filename.endsWith(extension), 'Selecione um ficheiro do formato indicado.');
      const arrayBuf = await (file as File).arrayBuffer();
      requireThat(arrayBuf.byteLength <= maxFile, 'O ficheiro excede o limite de 5 MB.', 413);
      const buffer = Buffer.from(arrayBuf);
      imported = { kind, buffer, parsed: await parseWorkbook(buffer, kind) };
    } else if (method === 'GET') {
      body = Object.fromEntries(url.searchParams.entries());
    } else {
      const raw = await req.text();
      if (raw.length > 128 * 1024) throw new RuleError(413, 'O pedido excede o limite.');
      if (raw.trim()) {
        try {
          body = JSON.parse(raw);
        } catch {
          throw new RuleError(400, 'Pedido inválido.');
        }
      }
    }

    requireThat(typeof body === 'object' && body && !Array.isArray(body), 'Pedido inválido.');

    if (action === 'push.key') {
      await store.read(state => session(state, cookie, now), ['users', 'sessions']);
      const { publicKey } = await getOrCreateVapidKeys(store);
      return jsonResponse({ publicKey }, 200);
    }

    if (action === 'push.test') {
      const user = await store.read(state => session(state, cookie, now), ['users', 'sessions']);
      const sent = await sendPushToUser(store, user.id, {
        title: 'MCI Porto · Notificação ativa',
        body: 'Os lembretes de aniversários e formulário semanal estão a funcionar neste dispositivo.',
        url: '/?view=notices',
        tag: 'mci-test',
        renotify: true,
      });
      return jsonResponse({ sent }, 200);
    }

    if (action === 'email-alerts.send') {
      const smtpConfigured = isMailConfigured();
      const queued = await store.transaction(state => {
        const user = session(state, cookie, now);
        requireThat(user.role === 'admin', 'Não tem permissão para esta ação.', 403);
        return scheduleEmailAlerts(state, now, { origin: url.origin, forceNow: true });
      }, writeScopes['email-alerts.send']);
      let sent = 0;
      if (smtpConfigured && queued > 0) {
        const mailer = transport();
        if (mailer) {
          try {
            for (let i = 0; i < Math.min(queued, 30); i++) {
              if (!await sendNext(store, mailer)) break;
              sent++;
            }
          } finally {
            mailer.close();
          }
        }
      }
      return jsonResponse({ queued, sent, smtpConfigured }, 200);
    }

    const isAuth = action.startsWith('auth.') || action.startsWith('users.') || action === 'me';
    const readScope = readScopes[action];
    const runOperation = async (state: any) => {
      if (isAuth) {
        try {
          return await auth(state, action, body, { now, ip, params, cookie });
        } catch (error) {
          if (error instanceof RuleError) return error;
          throw error;
        }
      }
      const user = session(state, cookie, now);
      if (action === 'reminders.today') return buildTodayReminders(state, user, now);
      if (action === 'push.subscribe') return saveSubscription(state, user, body, now);
      if (action === 'push.unsubscribe') return removeSubscription(state, user, body);
      if (action === 'email-alerts.list') {
        requireThat(user.role === 'admin', 'Não tem permissão para esta ação.', 403);
        const smtpConfigured = isMailConfigured();
        return { recipients: listEmailAlerts(state), smtpConfigured };
      }
      if (action === 'email-alerts.update') {
        requireThat(user.role === 'admin', 'Não tem permissão para esta ação.', 403);
        const smtpConfigured = isMailConfigured();
        return { recipients: saveEmailAlerts(state, user, body, now), smtpConfigured };
      }
      if (action === 'email-alerts.preview') {
        requireThat(user.role === 'admin', 'Não tem permissão para esta ação.', 403);
        const topics = Array.isArray(body.topics) ? body.topics : [];
        return { preview: buildAlertEmail(state, { label: String(body.label || ''), topics }, now, url.origin) };
      }
      requireThat(can(user, action), 'Não tem permissão para esta ação.', 403);
      if (action === 'exports') throttle(state, 'export:' + user.id, now, 20, 3600000);
      if (action === 'contacts.delete') {
        throttle(state, 'erase:' + user.id, now, 12);
        try {
          await reauthenticate(user, body.password);
        } catch (error) {
          if (error instanceof RuleError) return error;
          throw error;
        }
      }
      return operate(state, user, action, imported ?? body, params, now);
    };
    const result = readScope
      ? await store.read(runOperation, readScope)
      : await store.transaction(runOperation, writeScopes[action]);

    if (result instanceof RuleError) throw result;

    const extraHeaders: Record<string, string> = {};
    if (result?.cookie) {
      extraHeaders['Set-Cookie'] = formatCookie(cookieName, result.cookie, Math.floor(ttl / 1000), secureCookie);
      delete result.cookie;
    } else if (result?.signedOut) {
      extraHeaders['Set-Cookie'] = formatCookie(cookieName, '', 0, secureCookie);
    }

    if (action === 'exports') {
      const ext = result.format;
      const bytes = await render(result);
      return new Response(new Uint8Array(bytes), {
        status: 200,
        headers: baseHeaders({
          'Content-Type': ext === 'pdf'
            ? 'application/pdf'
            : 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
          'Content-Disposition': `attachment; filename="${result.kind === 'contacts' ? 'agenda' : 'relatorio'}.${ext}"`,
          ...extraHeaders,
        }),
      });
    }

    return jsonResponse(result, responseStatus(action), extraHeaders);
  } catch (error) {
    return errorResponse(error);
  }
}
