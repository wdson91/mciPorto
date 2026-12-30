import { createHash, randomUUID } from 'node:crypto';
import { integer, period, requireThat } from './domain';
import { audit, reportStamp, weekSubmissions } from './sheets';
import { formUrl, prefillWeeklyForm } from './weekly-google-form';
import type { State } from '../db/mongo';

const pageSize = 20;

export function submissionDraft(report: any, prefilled = prefillWeeklyForm(report)) {
  const { answers, numericFields } = prefilled ?? prefillWeeklyForm({ ...report, form: formUrl })!;
  return { stamp: reportStamp(report), answers, numericFields };
}

function present(state: State, entry: any) {
  const { id, start, end, at, author, number = 1, answers = null } = entry;
  return { id, start, end, at, number, answers, authorName: entry.authorName ?? state.users[author]?.name ?? null };
}

export function listSubmissions(state: State, body: any) {
  const start = body.date ? period('weekly', body.date)[0] : undefined;
  const offset = body.offset === undefined ? 0 : integer(Number(body.offset), 'offset', 0, 1000000);
  const items = weekSubmissions(state, start);
  return { entries: items.slice(offset, offset + pageSize).map(entry => present(state, entry)), more: items.length > offset + pageSize };
}

function answerValue(value: any, numeric: boolean, label: string) {
  if (value === null || (typeof value === 'string' && !value.trim())) return null;
  if (numeric) {
    const number = typeof value === 'string' && /^\d+$/.test(value.trim()) ? Number(value) : value;
    return integer(number, label, 0, Number.MAX_SAFE_INTEGER);
  }
  requireThat(typeof value === 'string' && value.length <= (label === 'Outros eventos' ? 24000 : 400), 'Reveja o valor deste campo.', 422, [label]);
  return value.trim().replace(/\r\n?/g, '\n');
}

export function recordSubmission(state: State, user: any, report: any, body: any, now: Date) {
  requireThat(body.confirm === true, 'Confirme que enviou o formulário à sede.');
  requireThat(body.key === undefined || (typeof body.key === 'string' && /^[a-zA-Z0-9_-]{8,100}$/.test(body.key)), 'Chave de repetição inválida.');
  requireThat(
    body.stamp === undefined || (typeof body.stamp === 'string' && /^[a-f0-9]{64}$/.test(body.stamp) && Array.isArray(body.values)),
    'A versão confirmada precisa de incluir as respostas.',
  );
  const id = 'send-' + (body.key ?? randomUUID());
  const fingerprint = createHash('sha256').update(JSON.stringify([user.id, report.start, body.stamp, body.values])).digest('hex');
  const existing = state.submissions[id];
  if (existing) {
    requireThat(existing.fingerprint === fingerprint, 'Esta chave já pertence a outro envio.', 409);
    return present(state, { id, ...existing });
  }

  const draft = submissionDraft(report);
  const values = body.values === undefined ? draft.answers.map(([, value]) => value) : body.values;
  requireThat(Array.isArray(values) && values.length === draft.answers.length, 'Reveja todas as respostas antes de confirmar o envio.');
  const answers = draft.answers.map(([label], index) => [label, answerValue(values[index], draft.numericFields.includes(index), label)]);
  const [last] = weekSubmissions(state, report.start);
  const entry = {
    start: report.start, end: report.end, at: now.toISOString(), author: user.id, authorName: user.name ?? state.users[user.id]?.name,
    number: (last ? last.number ?? 1 : 0) + 1, stamp: body.stamp ?? draft.stamp, answers, fingerprint,
  };
  state.submissions[id] = entry;
  audit(state, user, 'reports.submitted', id, now);
  return present(state, { id, ...entry });
}
