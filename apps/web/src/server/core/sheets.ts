import { randomUUID, createHash } from 'node:crypto';
import { render } from './exports';
import { formUrl, eventChoices } from './weekly-google-form';
import { requireThat, countFields, integer, date, serviceTotals, groups, minorBaptisms, text, report, period } from './domain';
import type { State } from '../db/mongo';

export const all = (collection: Record<string, any>) => Object.values(collection);

export function lookup(collection: Record<string, any>, id: any) {
  requireThat(typeof id === 'string' && Object.hasOwn(collection, id), 'Registo não encontrado.', 404);
  return collection[id];
}

export function audit(state: State, user: any, action: string, id: any, now: Date, reason?: string) {
  const key = randomUUID();
  state.audit[key] = { id: key, actor: user?.id ?? null, action, resourceId: id ?? null, at: now.toISOString(), reason: reason ?? null };
}

export function isOffice(user: any) {
  return ['admin', 'secretary'].includes(user.role);
}

export function editVersion(row: any, body: any) {
  requireThat(row.version === body.version, 'O registo mudou. Atualize os dados e reveja a alteração.', 409);
}

export function openMonth(state: State, day: string) {
  requireThat(state.months[day.slice(0, 7)]?.status !== 'closed', 'O mês está fechado.', 409);
}

export function serviceData(body: any, draft = true) {
  const counts: Record<string, any> = Object.fromEntries(
    countFields.map(key => [key, body.counts?.[key] == null && draft ? null : integer(body.counts?.[key], key)]),
  );
  if (counts.includedVolunteers != null && counts.adults != null) {
    requireThat(
      counts.includedVolunteers <= counts.adults,
      'Os voluntários incluídos não podem exceder os adultos do auditório.',
      422,
      ['includedVolunteers'],
    );
  }
  return { date: date(body.date), order: integer(body.order, 'order', 1, 99), counts };
}

function eventData(body: any, draft = true) {
  const category = body.category;
  requireThat(['event', 'impact', 'baptism', 'cmc'].includes(category), 'Escolha uma categoria válida.', 422, ['category']);
  const number = (value: any, label: string, max?: number) => value == null && draft ? null : integer(value, label, 0, max);
  const values = body.metrics ?? {};
  let metrics: Record<string, any> = {};
  if (category === 'baptism') {
    metrics = Object.hasOwn(values, 'minors')
      ? { adults: number(values.adults, 'adults'), minors: number(values.minors, 'minors', 2000000) }
      : Object.fromEntries(groups.map(group => [group, number(values[group], group)]));
  }
  if (category === 'cmc') metrics = { completed: number(values.completed, 'completed') };
  const impactAudience = category === 'impact' ? body.impactAudience ?? '' : '';
  if (category === 'impact') {
    requireThat((draft && impactAudience === '') || groups.includes(impactAudience), 'Escolha o grupo etário do Impacto.', 422, ['impactAudience']);
  }
  const formEvent = category === 'event' ? body.formEvent : undefined;
  requireThat(formEvent === undefined || formEvent === '' || eventChoices.includes(formEvent), 'Escolha uma opção válida do formulário.', 422, ['formEvent']);
  return {
    date: date(body.date),
    title: text(body.title ?? formEvent, 'title'),
    category,
    responsible: text(body.responsible, 'responsible'),
    observations: text(body.observations, 'observations', 1500, true),
    metrics,
    impactAudience,
    formEvent,
    participants: ['event', 'impact'].includes(category) ? number(body.participants, 'participants') : 0,
  };
}

function presented(state: State, row: any) {
  return { ...row, authorName: state.users[row.author]?.name ?? '', reviewerName: state.users[row.reviewer]?.name ?? '' };
}

export function sheetOperation(state: State, user: any, kind: 'services' | 'events', verb: string, body: any, params: any, now: Date) {
  const rows = state[kind];
  if (verb === 'list') {
    return all(rows)
      .filter(row => isOffice(user) || row.author === user.id)
      .filter(row => !body.status || row.status === body.status)
      .sort((a, b) => b.date.localeCompare(a.date))
      .slice(Number(body.offset) || 0, (Number(body.offset) || 0) + 100)
      .map(row => presented(state, row));
  }
  if (verb === 'get') {
    const row = lookup(rows, params.id);
    requireThat(isOffice(user) || row.author === user.id, 'Acesso proibido.', 403);
    return presented(state, row);
  }
  if (verb === 'delete') {
    const previous = lookup(rows, params.id);
    requireThat(isOffice(user) || previous.author === user.id, 'Acesso proibido.', 403);
    requireThat(previous.status === 'draft', 'Apenas rascunhos podem ser eliminados.', 409);
    openMonth(state, previous.date);
    if (body?.version !== undefined) editVersion(previous, body);
    delete rows[previous.id];
    audit(state, user, kind + '.delete', previous.id, now);
    return { deleted: true };
  }
  requireThat(typeof body.key === 'string' && /^[a-zA-Z0-9_-]{8,100}$/.test(body.key), 'Inclua a chave de repetição do pedido.');
  const key = user.id + ':' + body.key;
  const fingerprint = createHash('sha256').update(JSON.stringify([kind, verb, params.id, body])).digest('hex');
  if (state.replays[key]) {
    const saved = state.replays[key];
    requireThat(saved.fingerprint === fingerprint, 'Esta chave já pertence a outro pedido.', 409);
    return saved.result;
  }
  const format = kind === 'services' ? serviceData : eventData;
  const previous = verb === 'create' ? null : lookup(rows, params.id);
  if (previous) {
    requireThat(isOffice(user) || previous.author === user.id, 'Acesso proibido.', 403);
    editVersion(previous, body);
    openMonth(state, previous.date);
  }
  const id = previous?.id ?? randomUUID();
  const next: any = { ...previous, id, version: (previous?.version ?? 0) + 1, updatedAt: now.toISOString() };
  if (verb === 'create' || verb === 'update') {
    if (previous) requireThat(isOffice(user) || ['draft', 'returned'].includes(previous.status), 'A ficha precisa de ser devolvida para ser corrigida.', 409);
    const data: any = format({
      ...body,
      impactAudience: body.impactAudience ?? previous?.impactAudience,
      formEvent: body.formEvent ?? previous?.formEvent,
    });
    const priorBaptisms = previous?.category === 'baptism' ? previous.metrics : null;
    if (
      data.category === 'baptism' && Number.isInteger(priorBaptisms?.children) && Number.isInteger(priorBaptisms?.youth)
      && data.metrics.minors === priorBaptisms.children + priorBaptisms.youth
    ) {
      Object.assign(data.metrics, { children: priorBaptisms.children, youth: priorBaptisms.youth });
    }
    openMonth(state, data.date);
    if (kind === 'services') {
      requireThat(!all(rows).some(row => row.id !== id && row.date === data.date && row.order === data.order), 'Já existe um culto com essa data e ordem.', 409);
    }
    Object.assign(next, data, { author: previous?.author ?? user.id, status: previous?.status === 'approved' ? 'pending' : previous?.status ?? 'draft' });
  } else if (verb === 'submit') {
    requireThat(['draft', 'returned'].includes(previous.status), 'A ficha já foi enviada.', 409);
    format(previous, false);
    if (kind === 'services') serviceTotals(previous.counts);
    next.status = 'pending';
  } else {
    requireThat(isOffice(user), 'Acesso proibido.', 403);
    requireThat(previous.status === 'pending', 'A ficha não está pendente.', 409);
    if (verb === 'return') {
      next.status = 'returned';
      next.returnReason = text(body.reason, 'reason', 500);
    } else {
      format(previous, false);
      if (kind === 'services') serviceTotals(previous.counts);
      next.status = 'approved';
      next.returnReason = '';
    }
    next.reviewer = user.id;
    next.reviewedAt = now.toISOString();
  }
  rows[id] = next;
  state.replays[key] = { fingerprint, result: next, at: now.toISOString() };
  audit(state, user, kind + '.' + verb, id, now, verb === 'return' ? 'returned_for_review' : undefined);
  return next;
}

export const defaultSettings = {
  church: 'MCI Porto',
  form: formUrl,
  formVerified: false,
  pastorPhone: '',
  noticeVersion: '1',
  notice: 'O contacto é facultativo. Pode retirar a autorização junto da secretaria.',
};

export const settings = (state: State) => state.settings.church ?? defaultSettings;

function liveReport(state: State, kind: string, day: string) {
  return { ...report(all(state.services), all(state.events), kind, day), church: settings(state).church };
}

export function weekSubmissions(state: State, start?: string) {
  return Object.entries(state.submissions)
    .filter(([, entry]) => !start || entry.start === start)
    .map(([id, entry]) => ({ id, ...entry }))
    .sort((a, b) => (start ? (b.number ?? 1) - (a.number ?? 1) : 0)
      || b.at.localeCompare(a.at) || (b.number ?? 1) - (a.number ?? 1) || b.id.localeCompare(a.id));
}

export function getReport(state: State, kind: string, day: string) {
  const [start, end] = period(kind, day);
  if (kind === 'monthly') {
    const entry = state.months[start.slice(0, 7)];
    if (entry?.status === 'closed') return { ...entry.versions.at(-1).report, closed: true, version: entry.versions.length };
  }
  const current = liveReport(state, kind, day);
  if (kind === 'annual') {
    const aggregates = Array.from({ length: 12 }, (_, i) => getReport(state, 'monthly', start.slice(0, 4) + '-' + String(i + 1).padStart(2, '0') + '-01'));
    const additive = ['adults', 'volunteers', 'auditoriumKids', 'mciKids', 'visitors', 'attendance', 'services', 'sundayServices', 'eventParticipants', 'impact', 'cmc'];
    for (const field of additive) current[field] = aggregates.reduce((sum, item) => sum + item[field], 0);
    for (const group of groups) current.baptisms[group] = aggregates.reduce((sum, item) => sum + item.baptisms[group], 0);
    current.baptisms.minors = aggregates.reduce((sum, item) => sum + minorBaptisms(item.baptisms), 0);
    current.average = current.services ? Math.round(current.attendance * 10 / current.services) / 10 : null;
    current.incomplete = aggregates.some(item => item.incomplete);
    current.events = aggregates.flatMap(item => item.events);
    current.evolution = aggregates.map(item => ({ date: item.start, attendance: item.attendance, provisional: !item.closed }));
  }
  if (kind === 'weekly') {
    const config = settings(state);
    current.form = config.form;
    current.formVerified = config.formVerified;
    current.otherEvents = current.events.slice(3);
    const impactGroups = new Set(
      all(state.events)
        .filter(event => event.status === 'approved' && event.category === 'impact' && event.participants > 0 && event.date >= start && event.date <= end)
        .map(event => event.impactAudience ?? ''),
    );
    const [audience] = impactGroups;
    if (impactGroups.size === 1 && groups.includes(audience as any)) current.impactAudience = audience;
    const [submission] = weekSubmissions(state, start);
    current.submission = submission ? { at: submission.at, number: submission.number ?? 1 } : null;
    current.needsReview = Boolean(submission && submission.stamp !== reportStamp(current));
  }
  return current;
}

export function reportStamp(rep: any) {
  const { submission, needsReview, form, formVerified, prefilledForm, submissionDraft, ...data } = rep;
  const { minors, ...splitBaptisms } = data.baptisms;
  if (minors === splitBaptisms.children + splitBaptisms.youth) data.baptisms = splitBaptisms;
  return createHash('sha256').update(JSON.stringify(data)).digest('hex');
}

export async function monthOperation(state: State, user: any, verb: string, body: any, month: string, now: Date) {
  date(month + '-01');
  const current = state.months[month] ?? { status: 'open', versions: [] };
  if (verb === 'versions') return current.versions.map(({ pdf, ...version }: any) => version);
  if (verb === 'reopen') {
    requireThat(current.status === 'closed', 'O mês já está aberto.', 409);
    const reason = text(body.reason, 'reason', 500);
    state.months[month] = { ...current, status: 'open', reason };
  } else {
    requireThat(current.status === 'open', 'O mês já está fechado.', 409);
    const snapshot = liveReport(state, 'monthly', month + '-01');
    requireThat(!snapshot.incomplete, 'Resolva as fichas por validar antes de fechar o mês.', 409);
    const number = current.versions.length + 1;
    const pdf = await render({ format: 'pdf', kind: 'monthly', report: { ...snapshot, version: number } });
    state.months[month] = {
      status: 'closed',
      versions: [...current.versions, {
        number, at: now.toISOString(), by: user.id,
        reopenReason: current.reason ?? '', rules: 1, report: snapshot, pdf: pdf.toString('base64'),
      }],
    };
  }
  audit(state, user, 'months.' + verb, month, now);
  const { status, versions } = state.months[month];
  return { status, version: versions.length };
}
