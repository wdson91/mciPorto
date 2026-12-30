import { randomUUID } from 'node:crypto';
import { requireThat, text, email, phone, date, archiveDeadline, anniversary, lisbonClock, normalizedName } from './domain';
import { all, lookup, audit, editVersion, settings } from './sheets';
import type { State } from '../db/mongo';

export function contactFields(body: any, today: string, imported = false) {
  const birth = body.birth ? date(body.birth) : '';
  const welcomed = body.welcomed ? date(body.welcomed) : '';
  requireThat((!birth || birth <= today) && (!welcomed || welcomed <= today), 'A data não pode estar no futuro.');
  return {
    name: text(body.name, 'name'),
    birth,
    phone: phone(body.phone, imported),
    email: email(body.email, true),
    welcomed,
    notes: text(body.notes, 'notes', 1500, true),
  };
}

export function newContact(state: State, data: any, now: Date) {
  const id = randomUUID();
  return state.contacts[id] = { ...data, id, version: 1, status: 'active', createdAt: now.toISOString() };
}

function hidePending(state: State, id: string) {
  for (const [key, item] of Object.entries(state.deliveries)) {
    if (!item.contactIds?.includes(id)) continue;
    if (item.entries) {
      item.entries = item.entries.filter((entry: any) => !entry.contactIds.includes(id));
      item.contactIds = [...new Set(item.entries.flatMap((entry: any) => entry.contactIds))];
      if (item.entries.length) continue;
    }
    state.deliveries[key] = { id: key, recipient: item.recipient, channel: item.channel, status: 'cancelled', at: item.at, due: item.due, occurrence: item.occurrence };
  }
}

export function eraseContact(state: State, id: string, now: Date) {
  if (!Object.hasOwn(state.contacts, id)) return;
  for (const [key, row] of Object.entries(state.relationships)) if ([row.from, row.to].includes(id)) delete state.relationships[key];
  for (const [key, row] of Object.entries(state.welcomes)) if (row.contactId === id) delete state.welcomes[key];
  for (const item of all(state.imports)) {
    for (const row of item.rows ?? []) {
      if (row.target === id || row.candidates?.some((candidate: any) => candidate.id === id)) {
        delete row.data;
        delete row.candidates;
        row.target = null;
        row.status = 'erased';
      }
    }
  }
  hidePending(state, id);
  delete state.contacts[id];
  state.deletions[id] = { id, at: now.toISOString() };
}

export function contactSearch(state: State, body: any) {
  const q = normalizedName(text(body.q, 'q', 150, true));
  const month = body.birthMonth == null || body.birthMonth === '' ? '' : String(body.birthMonth).padStart(2, '0');
  return all(state.contacts)
    .filter(row => row.status === (body.status === 'archived' ? 'archived' : 'active'))
    .filter(row => !q || normalizedName(row.name).includes(q) || row.phone.includes(q) || row.email.includes(q))
    .filter(row => !month || row.birth.slice(5, 7) === month)
    .sort((a, b) => a.name.localeCompare(b.name, 'pt-PT'));
}

export function contactOperation(state: State, user: any, verb: string, body: any, params: any, now: Date) {
  const today = lisbonClock(now).date;
  if (verb === 'search') return contactSearch(state, body).slice(Number(body.offset) || 0, (Number(body.offset) || 0) + 100);
  if (verb === 'create') {
    const created = newContact(state, contactFields(body, today), now);
    audit(state, user, 'contacts.create', created.id, now);
    return created;
  }
  const row = lookup(state.contacts, params.id);
  if (verb === 'get') {
    return {
      ...row,
      relationships: all(state.relationships).filter(item => [item.from, item.to].includes(row.id)).map(item => {
        const other = state.contacts[item.from === row.id ? item.to : item.from];
        return {
          id: item.id, contactId: other.id, name: other.name, status: other.status,
          type: item.type === 'parent' && item.to === row.id ? 'child' : item.type, wedding: item.wedding,
        };
      }),
    };
  }
  if (verb === 'delete') {
    requireThat(body.confirm === row.id, 'Confirme a eliminação definitiva.');
    eraseContact(state, row.id, now);
  } else {
    editVersion(row, body);
    if (verb === 'update') Object.assign(row, contactFields({ ...row, ...body }, today, !row.phone && !body.phone));
    if (verb === 'archive') {
      requireThat(row.status === 'active', 'O contacto já está arquivado.', 409);
      Object.assign(row, { status: 'archived', archivedOn: today, deleteOn: archiveDeadline(today) });
      hidePending(state, row.id);
    }
    if (verb === 'reactivate') {
      requireThat(row.status === 'archived', 'O contacto já está ativo.', 409);
      Object.assign(row, { status: 'active', archivedOn: null, deleteOn: null, remindersFrom: today });
    }
    if (verb === 'withdraw') {
      row.permission = { ...row.permission, allowed: false, withdrawnAt: now.toISOString() };
      hidePending(state, row.id);
    }
    row.version++;
  }
  audit(state, user, 'contacts.' + verb, row.id, now);
  return verb === 'delete' ? { deleted: true } : row;
}

export function relationship(state: State, user: any, verb: string, body: any, params: any, now: Date) {
  if (verb === 'delete') {
    lookup(state.relationships, params.id);
    delete state.relationships[params.id];
    audit(state, user, 'relationships.delete', params.id, now);
    return { deleted: true };
  }
  let { from, to, type } = body;
  requireThat(from !== to && ['spouse', 'parent', 'child', 'family', 'friend'].includes(type), 'Indique uma relação válida.');
  for (const id of [from, to]) lookup(state.contacts, id);
  if (type === 'child') { [from, to] = [to, from]; type = 'parent'; }
  if (type !== 'parent') [from, to] = [from, to].sort();
  const existing = all(state.relationships).find(row => row.type === type && row.from === from && row.to === to);
  const wedding = type === 'spouse' && body.wedding ? date(body.wedding) : '';
  requireThat(!wedding || wedding <= lisbonClock(now).date, 'A data de casamento não pode estar no futuro.');
  const id = existing?.id ?? randomUUID();
  state.relationships[id] = { id, from, to, type, wedding, createdAt: existing?.createdAt ?? now.toISOString() };
  audit(state, user, 'relationships.save', id, now);
  return state.relationships[id];
}

export function birthdays(state: State, month: string) {
  date(month + '-01');
  const inMonth = (day: string) => day.slice(0, 7) === month;
  const year = +month.slice(0, 4);
  const rows: any[] = [];
  for (const contact of all(state.contacts)) {
    if (contact.status !== 'active' || !contact.birth) continue;
    const day = anniversary(contact.birth, year);
    if (inMonth(day)) rows.push({ id: contact.id, type: 'birth', names: [contact.name], date: day, original: contact.birth.slice(5), contactIds: [contact.id] });
  }
  for (const item of all(state.relationships)) {
    if (item.type !== 'spouse' || !item.wedding) continue;
    const couple = [state.contacts[item.from], state.contacts[item.to]];
    if (!couple.every(contact => contact?.status === 'active')) continue;
    const day = anniversary(item.wedding, year);
    if (inMonth(day)) rows.push({ id: item.id, type: 'wedding', date: day, names: couple.map(contact => contact.name), original: item.wedding.slice(5), contactIds: [item.from, item.to] });
  }
  return rows.sort((a, b) => a.date.localeCompare(b.date) || a.names[0].localeCompare(b.names[0], 'pt-PT'));
}

export function welcomes(state: State, user: any, verb: string, body: any, params: any, now: Date) {
  if (verb === 'list') return all(state.welcomes).filter(row => row.status === 'pending').sort((a, b) => a.at.localeCompare(b.at)).slice(0, 100);
  if (verb === 'create') {
    requireThat(body.consent === true && body.notice === settings(state).noticeVersion, 'Confirme a autorização e a versão atual do aviso.');
    const id = randomUUID();
    state.welcomes[id] = { id, name: text(body.name, 'name'), phone: phone(body.phone), status: 'pending', at: now.toISOString(), notice: body.notice };
    audit(state, user, 'welcomes.create', id, now);
    return { received: true };
  }
  const row = lookup(state.welcomes, params.id);
  requireThat(row.status === 'pending', 'O pedido já foi tratado.', 409);
  if (verb === 'discard') {
    delete state.welcomes[row.id];
    audit(state, user, 'welcomes.discard', row.id, now);
    return { discarded: true };
  }
  const today = lisbonClock(now).date;
  const welcomed = date(body.welcomed || today);
  requireThat(welcomed <= today, 'A data de boas-vindas não pode estar no futuro.');
  const contact = body.contactId
    ? lookup(state.contacts, body.contactId)
    : newContact(state, contactFields({
        name: body.name ?? row.name,
        phone: body.phone ?? row.phone,
        email: body.email ?? '',
        birth: body.birth ?? '',
        notes: body.notes ?? '',
        welcomed,
      }, today), now);
  requireThat(contact.status === 'active', 'Reative o contacto antes de concluir o acolhimento.', 409);
  contact.welcomed = welcomed;
  contact.permission = { purpose: 'welcome_contact', basis: 'consent', allowed: true, notice: row.notice, at: row.at };
  if (body.contactId) contact.version++;
  state.welcomes[row.id] = { id: row.id, contactId: contact.id, status: 'completed', at: row.at, completedAt: now.toISOString() };
  audit(state, user, 'welcomes.complete', row.id, now);
  return { contactId: contact.id };
}
