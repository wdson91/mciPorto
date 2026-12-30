import { requireThat, text, phone, lisbonClock } from './domain';
import { all, audit, sheetOperation, settings, getReport, monthOperation } from './sheets';
import { birthdays, contactSearch, contactOperation, relationship, welcomes } from './contacts';
import { batches, refresh } from './batches';
import { eventChoices, impactLabels, prefillWeeklyForm } from './weekly-google-form';
import { submissionDraft, listSubmissions, recordSubmission } from './form-submissions';
import { rules, notifications } from './notifications';
import type { State } from '../db/mongo';

const office = ['admin', 'secretary'];
const readers = [...office, 'pastor'];
const operators = [...office, 'assistant'];

export function can(user: any, action: string): boolean {
  const [area, verb] = action.split('.');
  const perArea: Record<string, string[]> = {
    contacts: verb === 'delete' ? ['admin'] : office,
    relationships: office,
    welcomes: ['create', 'notice'].includes(verb) ? operators : office,
    services: ['approve', 'return'].includes(verb) ? office : operators,
    events: ['approve', 'return'].includes(verb) ? office : operators,
    reports: ['submitted', 'submissions'].includes(verb) ? office : readers,
    months: verb === 'versions' ? readers : office,
    exports: office,
    birthdays: verb === 'message' ? office : readers,
    rules: ['admin'],
    imports: ['admin'],
    audit: ['admin'],
    notifications: [...readers, 'assistant'],
    settings: ['admin'],
    tasks: ['admin'],
  };
  return Boolean(perArea[area]?.includes(user.role));
}

export async function operate(state: State, user: any, action: string, body: any = {}, params: any = {}, now = new Date()): Promise<any> {
  requireThat(can(user, action), 'Não tem permissão para esta ação.', 403);
  const [area, verb] = action.split('.');
  const today = lisbonClock(now).date;
  if (action === 'events.options') return { formEvents: eventChoices, impactGroups: impactLabels };
  if (area === 'services' || area === 'events') return sheetOperation(state, user, area, verb, body, params, now);
  if (area === 'contacts') return contactOperation(state, user, verb, body, params, now);
  if (area === 'relationships') return relationship(state, user, verb, body, params, now);
  if (area === 'welcomes') {
    if (verb === 'notice') return { version: settings(state).noticeVersion, text: settings(state).notice };
    return welcomes(state, user, verb, body, params, now);
  }
  if (area === 'reports') {
    if (verb === 'submissions') return listSubmissions(state, body);
    const data = getReport(state, verb === 'submitted' ? 'weekly' : verb, body.date || today);
    if (verb === 'submitted') return recordSubmission(state, user, data, body, now);
    if (verb === 'weekly' && office.includes(user.role)) {
      data.prefilledForm = prefillWeeklyForm(data);
      data.submissionDraft = submissionDraft(data, data.prefilledForm);
    }
    return data;
  }
  if (area === 'months') return monthOperation(state, user, verb, body, params.month, now);
  if (area === 'birthdays') {
    if (verb === 'message') {
      const telephone = settings(state).pastorPhone;
      requireThat(telephone, 'O administrador ainda não configurou o número do pastor.');
      return { phone: telephone, text: 'Olá! Há aniversários para rever no painel da agenda.' };
    }
    return birthdays(state, body.month || today.slice(0, 7)).map(({ contactIds, ...item }) => item);
  }
  if (area === 'notifications') return notifications(state, user, verb, params, now);
  if (area === 'rules') return verb === 'list' ? all(state.rules) : rules(state, user, body, now);
  if (area === 'imports') return verb === 'refresh' ? refresh(state, params.id, now) : batches(state, user, verb, body, params, now);
  if (area === 'audit') return all(state.audit).sort((a, b) => b.at.localeCompare(a.at)).slice(Number(body.offset) || 0, (Number(body.offset) || 0) + 100);
  if (area === 'tasks') {
    const counts: Record<string, number> = {};
    for (const delivery of all(state.deliveries)) counts[delivery.status] = (counts[delivery.status] ?? 0) + 1;
    return { scheduler: state.tasks.scheduler ?? null, email: counts, backup: state.tasks.backup ?? null };
  }
  if (area === 'settings') {
    if (verb === 'get') return settings(state);
    const church = text(body.church, 'church');
    const form = text(body.form, 'form', 300);
    requireThat(/^https:\/\/docs\.google\.com\/forms\/d\/(?:e\/)?[a-zA-Z0-9_-]+\/viewform$/.test(form), 'Indique uma ligação válida para o formulário.');
    const notice = text(body.notice, 'notice', 4000);
    const noticeVersion = text(body.noticeVersion, 'noticeVersion', 40);
    requireThat(notice === settings(state).notice || noticeVersion !== settings(state).noticeVersion, 'Altere a versão quando mudar o aviso de privacidade.');
    state.settings.church = { church, form, formVerified: body.formVerified === true, pastorPhone: phone(body.pastorPhone, true), notice, noticeVersion };
    audit(state, user, action, null, now);
    return settings(state);
  }
  if (area === 'exports') {
    requireThat(body.confirm === true, 'Confirme a exportação.');
    let data: any;
    if (body.kind === 'contacts') {
      const rows = contactSearch(state, body.filters || {});
      data = { format: 'xlsx', kind: 'contacts', rows, filters: body.filters || {} };
    } else {
      requireThat(['weekly', 'monthly', 'annual'].includes(body.kind) && ['xlsx', 'pdf'].includes(body.format), 'Escolha o relatório e o formato.');
      let result = getReport(state, body.kind, body.date || today);
      let frozenPdf: string | undefined;
      if (body.version != null) {
        const version = body.kind === 'monthly' && Number.isInteger(body.version)
          ? state.months[result.start.slice(0, 7)]?.versions[body.version - 1] : null;
        requireThat(version, 'Versão do relatório não encontrada.', 404);
        result = { ...version.report, closed: true, version: version.number };
        frozenPdf = version.pdf;
      } else if (result.closed) {
        frozenPdf = state.months[result.start.slice(0, 7)]?.versions.at(-1)?.pdf;
      }
      data = { format: body.format, kind: body.kind, report: result, frozenPdf };
    }
    audit(state, user, action, null, now, body.kind === 'contacts' ? 'contacts' : 'report');
    return data;
  }
}
