'use client';
import { useRef, useState, type FormEvent } from 'react';
import { ArrowUpRight, CalendarDays, Plus, Trash2 } from 'lucide-react';
import { api } from '@mci/api-client';
import { DateField, Field, Select } from '@mci/ui';
import { Dialog, Empty, Feedback, Section, Status, civil, formData, localDate, office, useAction, useLoad, type User } from './common';

const countLabels = {
  adults: 'Adultos no auditório', includedVolunteers: 'Voluntários incluídos nos adultos', roomVolunteers: 'Voluntários nas salas',
  auditoriumKids: 'Crianças no auditório', mciKids: 'Crianças no MCI Kids', visitors: 'Visitantes',
};
type Count = keyof typeof countLabels;
const countKeys = Object.keys(countLabels) as Count[];
const categoryLabels = { event: 'Evento', impact: 'Impacto', baptism: 'Batismo', cmc: 'CMC' };
type Category = keyof typeof categoryLabels;
type Sheet = {
  id: string; version: number; date: string; status: string; author: string; authorName?: string; reviewerName?: string; updatedAt: string; returnReason?: string;
  order?: number; counts?: Record<Count, number | null>; title?: string; category?: Category; responsible?: string;
  observations?: string; participants?: number | null; impactAudience?: string; formEvent?: string; metrics?: Record<string, number | null>;
};
export function Sheets({ kind, user, initialCreate }: { kind: 'services' | 'events'; user: User; initialCreate?: boolean }) {
  const service = kind === 'services';
  const [offset, setOffset] = useState(0);
  const [status, setStatus] = useState('');
  const [editing, setEditing] = useState<Sheet | 'new' | null>(initialCreate ? 'new' : null);
  const list = useLoad<Sheet[]>('/' + kind + '?offset=' + offset + '&status=' + status);
  const title = service ? 'culto' : 'evento';
  return <>
    <Section title={service ? 'Fichas de culto' : 'Fichas de eventos'} action={<button onClick={() => setEditing('new')}><Plus size={16} aria-hidden="true" /> Registar {title}</button>}>
      <div className="toolbar"><Select label="Estado" value={status} onChange={event => { setStatus(event.target.value); setOffset(0); }}>
        <option value="">Todos</option><option value="draft">Rascunhos</option><option value="pending">Pendentes</option><option value="approved">Aprovadas</option><option value="returned">Devolvidas</option>
      </Select></div>
      <Feedback {...list} />
      {!list.loading && list.data?.length === 0 && <Empty>Nenhuma ficha para mostrar.</Empty>}
      <div className="rows">{list.data?.map(row => <button className="record" key={row.id} onClick={() => setEditing(row)}>
        <span className="record-icon" aria-hidden="true"><CalendarDays size={18} /></span><span><strong>{service ? 'Culto ' + row.order : row.title}</strong><small>{civil(row.date)}</small></span><Status status={row.status} /><span className="record-arrow" aria-hidden="true"><ArrowUpRight size={17} /></span>
      </button>)}</div>
      <div className="actions">
        {offset > 0 && <button className="secondary" onClick={() => setOffset(offset - 100)}>Anterior</button>}
        {list.data?.length === 100 && <button className="secondary" onClick={() => setOffset(offset + 100)}>Seguinte</button>}
      </div>
    </Section>
    {editing && <Dialog title={editing === 'new' ? 'Registar ' + title : 'Ficha de ' + title} onClose={() => setEditing(null)}>
      <SheetForm key={editing === 'new' ? 'new' : editing.id} kind={kind} user={user} initial={editing === 'new' ? undefined : editing}
        changed={() => list.reload()} deleted={() => { list.reload(); setEditing(null); }} />
    </Dialog>}
  </>;
}
function SheetForm({ kind, user, initial, changed, deleted }: { kind: string; user: User; initial?: Sheet; changed: () => void; deleted: () => void }) {
  const service = kind === 'services';
  const [row, setRow] = useState(initial);
  const [category, setCategory] = useState<Category>(initial?.category ?? 'event');
  const catalog = useLoad<{ formEvents: string[]; impactGroups: Record<string, string> }>(service ? '' : '/events/options');
  const [selection, setSelection] = useState<string>();
  const normalize = (value: string) => value.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLocaleLowerCase('pt-PT').trim();
  const legacyChoice = catalog.data?.formEvents.find(choice => normalize(choice) === normalize(row?.title ?? ''));
  const eventChoice = selection ?? (row?.formEvent !== undefined ? row.formEvent || 'other' : row?.title ? legacyChoice ?? 'other' : '');
  const official = category === 'event' && Boolean(catalog.data?.formEvents.includes(eventChoice));
  const [counts, setCounts] = useState<Record<Count, string>>(() => Object.fromEntries(countKeys.map(key => [key, String(initial?.counts?.[key] ?? '')])) as Record<Count, string>);
  const { children: legacyChildren, youth: legacyYouth, minors } = row?.metrics ?? {};
  const minorCount = minors ?? (legacyChildren != null && legacyYouth != null ? legacyChildren + legacyYouth : '');
  const [reason, setReason] = useState('');
  const [confirmDelete, setConfirmDelete] = useState(false);
  const task = useAction();
  const attempt = useRef(new Map<string, string>());
  const pendingSubmit = useRef<{ sheet: Sheet; payload: string } | null>(null);
  const base = '/' + kind;
  const isOffice = office(user);
  const editable = !row || isOffice || ['draft', 'returned'].includes(row.status);
  const canSubmit = !row || ['draft', 'returned'].includes(row.status);
  const total = Number(counts.adults) + Number(counts.roomVolunteers) + Number(counts.auditoriumKids) + Number(counts.mciKids) + Number(counts.visitors);
  const filledCount = countKeys.filter(key => counts[key] !== '').length;
  const complete = filledCount === countKeys.length;
  function update(persisted: Sheet) { setRow({ ...persisted, authorName: row?.authorName || (persisted.author === user.id ? user.name : ''), reviewerName: row?.reviewerName }); changed(); }
  function send(path: string, method: string, body: Record<string, unknown>) {
    const identity = JSON.stringify([path, method, body]);
    const key = attempt.current.get(identity) ?? crypto.randomUUID();
    attempt.current.set(identity, key);
    return api<Sheet>(path, method, { ...body, key });
  }
  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const submitting = (event.nativeEvent as SubmitEvent).submitter?.getAttribute('value') === 'submit';
    const raw = formData(event);
    const numeric = (key: string) => raw[key] === '' || raw[key] === undefined ? null : Number(raw[key]);
    const contents = service ? { date: raw.date, order: Number(raw.order), counts: Object.fromEntries(countKeys.map(key => [key, numeric(key)])) }
      : { date: raw.date, title: official ? eventChoice : raw.title, formEvent: category === 'event' ? official ? eventChoice : '' : undefined, category, responsible: raw.responsible, observations: raw.observations,
        participants: numeric('participants'), impactAudience: raw.impactAudience, metrics: { adults: numeric('metricAdults'), minors: numeric('metricMinors'), completed: numeric('completed') } };
    void task.run(async () => {
      if (submitting && service && !complete) throw new Error('Preencha todas as contagens, incluindo os zeros, antes de enviar.');
      if (submitting && !service && category === 'impact' && !raw.impactAudience) throw new Error('Escolha o grupo etário do Impacto.');
      if (submitting && !service && (['event','impact'].includes(category) ? numeric('participants') === null : category === 'cmc' ? numeric('completed') === null : ['metricAdults','metricMinors'].some(key => numeric(key) === null))) {
        throw new Error('Preencha todas as contagens da categoria antes de enviar.');
      }
      const payload = JSON.stringify(contents);
      const retry = submitting && pendingSubmit.current?.payload === payload ? pendingSubmit.current.sheet : null;
      const saved = retry ?? await send(row ? base + '/' + row.id : base, row ? 'PATCH' : 'POST', { ...contents, version: row?.version });
      update(saved);
      pendingSubmit.current = submitting ? { sheet: saved, payload } : null;
      if (submitting) {
        update(await send(base + '/' + saved.id + '/submit', 'POST', { version: saved.version }));
        pendingSubmit.current = null;
      }
    }, submitting ? 'Ficha enviada para validação.' : 'Alterações guardadas.');
  }
  const action = (verb: string) => row && void task.run(async () => {
    update(await send(base + '/' + row.id + '/' + verb, 'POST', { version: row.version, ...(verb === 'return' ? { reason } : {}) }));
  }, verb === 'approve' ? 'Ficha aprovada.' : 'Ficha devolvida.');
  return <>
    {row && <div className="sheet-meta"><Status status={row.status} />{(row.authorName || row.author === user.id) && <small>Registada por {row.authorName || user.name}</small>}<small>Atualizada em {new Intl.DateTimeFormat('pt-PT', { dateStyle: 'short', timeStyle: 'short', timeZone: 'Europe/Lisbon' }).format(new Date(row.updatedAt))}</small></div>}
    {row?.returnReason && <Feedback message={'Motivo da devolução: ' + row.returnReason} />}
    <Feedback {...task} />
    {!service && <Feedback {...catalog} />}
    {catalog.error && <button className="secondary" onClick={catalog.reload}>Tentar carregar opções</button>}
    <form onSubmit={save} key={row?.id ?? 'draft'}>
      <fieldset disabled={!editable || task.busy || (!service && !catalog.data)}>
        <div className={service ? "form-grid service-grid" : "form-grid"}>
          <DateField label="Data" name="date" defaultValue={row?.date || localDate()} required />
          {service ? <Field label="Ordem do culto" name="order" type="number" min={1} max={99} defaultValue={row?.order || 1} required /> :
            <Select label="Categoria" name="category" value={category} onChange={event => setCategory(event.target.value as Category)}>
              {Object.entries(categoryLabels).map(([key, label]) => <option value={key} key={key}>{label}</option>)}
            </Select>}
          {service ? countKeys.map(key => <Field key={key} label={countLabels[key]} name={key} type="number" min={0} max={1000000}
            inputMode="numeric" value={counts[key]} onChange={event => setCounts(current => ({ ...current, [key]: event.target.value }))} aria-invalid={task.fields.includes(key)} />) :
            <>
              {category === 'event' && <Select label="Evento no formulário da sede" name="formEvent" value={eventChoice} onChange={event => setSelection(event.target.value)} required>
                <option value="">Selecione</option>
                {catalog.data?.formEvents.map(choice => <option value={choice} key={choice}>{choice}</option>)}
                <option value="other">Outro evento</option>
              </Select>}
              {((category === 'event' && eventChoice === 'other') || category !== 'event') &&
                <Field key={category} label="Nome do evento" name="title" defaultValue={row?.category === category ? row.title : category === 'event' ? '' : categoryLabels[category]}
                  maxLength={160} required /> }
              <Field label="Responsável" name="responsible" defaultValue={row?.responsible} maxLength={160} required />
              {['event','impact'].includes(category) && <Field label="Participantes" name="participants" type="number" min={0} inputMode="numeric" defaultValue={row?.participants ?? ''} />}
              {category === 'impact' && <Select label="Grupo etário do Impacto" name="impactAudience" defaultValue={row?.impactAudience ?? ''}>
                <option value="">Selecione</option>
                {Object.entries(catalog.data?.impactGroups ?? {}).map(([value, name]) => <option key={value} value={value}>{name}</option>)}
              </Select>}
              {category === 'baptism' && <>
                <Field label="Adultos batizados" name="metricAdults" type="number" min={0} max={1000000} inputMode="numeric" defaultValue={row?.metrics?.adults ?? ''} />
                <Field label="Crianças/Adolescentes Batizados:" name="metricMinors" type="number" min={0} max={2000000} inputMode="numeric" defaultValue={minorCount} />
              </>}
              {category === 'cmc' && <Field label="Alunos que concluíram o CMC" name="completed" type="number" min={0} inputMode="numeric" defaultValue={row?.metrics?.completed ?? ''} />}
              <label className="field span">Observações<textarea name="observations" maxLength={1500} defaultValue={row?.observations} /></label>
            </>}
        </div>
      </fieldset>
      {(service || editable) && <div className="sheet-footer">
        {service && <div className={complete ? 'live-total is-complete' : 'live-total'} role="status">
          <div className="live-total-copy">
            <span>{complete ? 'Total de presenças' : 'Total parcial'}</span>
            <small>{filledCount}/{countKeys.length} campos preenchidos</small>
          </div>
          <strong data-testid="attendance-total">{total}</strong>
        </div>}
        {editable && <div className="actions">
          <button className="secondary" value="save" disabled={task.busy || (!service && !catalog.data)}>{row?.status === 'approved' ? 'Guardar para nova validação' : row?.status === 'pending' ? 'Guardar alterações' : 'Guardar rascunho'}</button>
          {canSubmit && <button value="submit" disabled={task.busy || (!service && !catalog.data)}>Enviar para validação</button>}
          {row?.status === 'draft' && !confirmDelete && (
            <button type="button" className="plain" disabled={task.busy} onClick={() => setConfirmDelete(true)}><Trash2 size={16} aria-hidden="true" /> Eliminar rascunho</button>
          )}
          {row?.status === 'draft' && confirmDelete && <>
            <button type="button" className="danger" disabled={task.busy} onClick={() => void task.run(async () => {
              await api(base + '/' + row.id, 'DELETE', { version: row.version });
              deleted();
            }, 'Rascunho eliminado.')}>Confirmar eliminação</button>
            <button type="button" className="secondary" disabled={task.busy} onClick={() => setConfirmDelete(false)}>Cancelar</button>
          </>}
        </div>}
      </div>}
    </form>
    {row?.status === 'pending' && isOffice && <div className="review">
      <h3>Validação</h3>
      <Field label="Motivo da devolução" value={reason} onChange={event => setReason(event.target.value)} maxLength={500} />
      <div className="actions"><button className="secondary" onClick={() => action('return')} disabled={task.busy || !reason.trim()}>Devolver ficha</button>
        <button onClick={() => action('approve')} disabled={task.busy}>Aprovar ficha</button></div>
    </div>}
  </>;
}
