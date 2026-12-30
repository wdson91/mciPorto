import { createHash, randomUUID } from 'node:crypto';
import { isDeepStrictEqual as equal } from 'node:util';
import { requireThat, normalizedName, lisbonClock, shift } from './domain';
import { parseWorkbook } from './imports';
import { all, lookup, audit, openMonth } from './sheets';
import { newContact, contactFields } from './contacts';
import type { State } from '../db/mongo';

function candidates(state: State, kind: string, row: any) {
  if (kind === 'services') return all(state.services).filter(item => item.date === row.data.date && item.order === row.data.order);
  const known = row.stableSource && all(state.contacts).filter(item => item.importSource === row.source);
  return known?.length ? known : all(state.contacts).filter(item => normalizedName(item.name) === normalizedName(row.data.name)
    || Boolean(row.data.phone && item.phone === row.data.phone));
}

function differences(state: State, batch: any, row: any) {
  const targets = candidates(state, batch.kind, row);
  const same = targets.length === 1 && (batch.kind === 'services'
    ? equal(targets[0].counts, row.data.counts)
    : ['name', 'birth', 'phone', 'email'].every(field => targets[0][field] === row.data[field]));
  const status = batch.kind === 'services' && !targets.length && state.months[row.data.date.slice(0, 7)]?.status === 'closed' ? 'closed'
    : !targets.length ? 'new' : same && targets[0].status !== 'archived' ? 'unchanged' : 'conflict';
  return {
    ...row,
    status,
    candidates: targets.map((item: any) => ({
      id: item.id, version: item.version, status: item.status,
      label: batch.kind === 'contacts' ? item.name : item.date,
      ...(batch.kind === 'contacts' ? { phone: item.phone, birth: item.birth } : { counts: item.counts }),
    })),
  };
}

export async function batches(state: State, user: any, verb: string, body: any, params: any, now: Date) {
  if (verb === 'list') return all(state.imports).map(({ rows, ...item }) => item).sort((a, b) => b.at.localeCompare(a.at)).slice(0, 100);
  if (verb === 'create') {
    const { kind, buffer } = body;
    requireThat(Buffer.isBuffer(buffer), 'Selecione um ficheiro.');
    const digest = createHash('sha256').update(buffer).digest('hex');
    const previous = all(state.imports).find(item => item.digest === digest && item.kind === kind && item.status !== 'expired');
    if (previous) return previous;
    const parsed = body.parsed ?? await parseWorkbook(buffer, kind);
    const id = randomUUID();
    const batch: any = { id, kind, digest, status: 'preview', at: now.toISOString(), author: user.id, empty: parsed.empty, total: parsed.rows.length };
    const sourceCounts = new Map<string, number>();
    for (const row of parsed.rows) sourceCounts.set(row.source, (sourceCounts.get(row.source) ?? 0) + 1);
    batch.rows = parsed.rows.map((row: any) => differences(state, batch, { ...row, stableSource: sourceCounts.get(row.source) === 1 }));
    state.imports[id] = batch;
    audit(state, user, 'imports.create', id, now);
    return batch;
  }
  const batch = lookup(state.imports, params.id);
  if (verb === 'get' || batch.status === 'committed') return batch;
  requireThat(batch.status === 'preview' && +now - Date.parse(batch.at) < 86400000 * 7, 'A pré-visualização expirou.', 409);
  requireThat(body.review === true, 'Confirme a revisão da pré-visualização.');
  const decisions = body.decisions ?? {};
  const plans = batch.rows.map((row: any) => {
    if (!row.data) return { row, choice: 'skip' };
    const current = differences(state, batch, row);
    requireThat(current.status === row.status && equal(current.candidates, row.candidates), 'Os dados mudaram. Atualize a pré-visualização antes de confirmar.', 409);
    const decision = decisions[row.line];
    const choice = decision?.action ?? (row.status === 'new' && (!row.issues.length || body.acceptIssues === true) ? 'create' : 'skip');
    requireThat(['skip', 'create', 'update'].includes(choice), 'Indique uma decisão válida.');
    if (choice === 'skip') return { row, choice, unchanged: row.status === 'unchanged' };
    requireThat(row.status !== 'closed' && row.status !== 'unchanged', 'A linha está bloqueada ou inalterada.', 409);
    const target = row.candidates.find((item: any) => item.id === decision?.target);
    if (choice === 'update') requireThat(target, 'Selecione o registo a corrigir.');
    if (choice === 'create' && row.candidates.length) requireThat(batch.kind === 'contacts' && decision?.action === 'create', 'Existe um registo para essa ficha.', 409);
    if (batch.kind === 'services') openMonth(state, row.data.date);
    const data = batch.kind === 'contacts' ? contactFields(row.data, lisbonClock(now).date, true) : row.data;
    return { row, choice, target, data };
  });
  const targets = new Set<string>();
  for (const { target } of plans) {
    if (!target) continue;
    requireThat(!targets.has(target.id), 'Cada registo só pode ser corrigido por uma linha.', 409);
    targets.add(target.id);
  }
  batch.summary = { created: 0, updated: 0, unchanged: 0, skipped: 0 };
  batch.rows = plans.map(({ row, choice, target, data, unchanged }: any) => {
    let id = target?.id;
    const outcome = choice === 'skip' ? unchanged ? 'unchanged' : 'skipped' : choice === 'create' ? 'created' : 'updated';
    if (choice !== 'skip') {
      if (batch.kind === 'contacts') {
        if (choice === 'create') id = newContact(state, { ...data, remindersFrom: shift(lisbonClock(now).date, 1) }, now).id;
        else {
          const { name, birth, phone, email } = data;
          Object.assign(state.contacts[id], { name, birth, phone, email, remindersFrom: shift(lisbonClock(now).date, 1), version: state.contacts[id].version + 1 });
        }
        if (row.stableSource) state.contacts[id].importSource = row.source;
      } else {
        id ??= randomUUID();
        const previous = state.services[id];
        state.services[id] = {
          ...previous, ...data, id, status: 'pending', author: previous?.author ?? user.id,
          version: (previous?.version ?? 0) + 1, updatedAt: now.toISOString(),
        };
      }
    }
    batch.summary[outcome]++;
    return { line: row.line, source: row.source, issues: row.issues, status: outcome, target: id ?? (unchanged ? row.candidates[0]?.id : null) };
  });
  batch.status = 'committed';
  batch.committedAt = now.toISOString();
  audit(state, user, 'imports.commit', batch.id, now);
  return batch;
}

export function refresh(state: State, id: string, now: Date) {
  const batch = lookup(state.imports, id);
  requireThat(batch.status === 'preview' && +now - Date.parse(batch.at) < 86400000 * 7, 'A pré-visualização expirou.', 409);
  batch.rows = batch.rows.map((row: any) => row.data ? differences(state, batch, row) : row);
  return batch;
}
