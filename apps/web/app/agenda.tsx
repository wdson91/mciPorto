'use client';
import { useState } from 'react';
import { ArrowUpRight, Download, Plus, Search, UserRound } from 'lucide-react';
import { api, download } from '@mci/api-client';
import { DateField, Field, Select } from '@mci/ui';
import { Dialog, Empty, Feedback, Section, Status, civil, formData, localDate, office, useAction, useLoad, type User } from './common';

type Link = { id: string; contactId: string; name: string; type: string; wedding: string; status: string };
type Contact = { id: string; name: string; status: string; version: number; birth: string; welcomed: string; phone: string; email: string; notes: string;
  deleteOn?: string; relationships?: Link[]; permission?: { allowed: boolean } };
const relations = { spouse: 'Cônjuge', parent: 'Progenitor de', child: 'Filho/a de', family: 'Familiar', friend: 'Amigo/a' };
const months = Array.from({ length: 12 }, (_, i) => new Intl.DateTimeFormat('pt-PT', { month: 'long', timeZone: 'UTC' }).format(new Date(Date.UTC(2026, i, 1))));
export function Agenda({ user }: { user: User }) {
  const [filters, setFilters] = useState({ q: '', status: 'active', birthMonth: '', offset: 0 });
  const list = useLoad<Contact[]>('/contacts/search', 'POST', filters);
  const [panel, setPanel] = useState<string | null>(null);
  const [exporting, setExporting] = useState(false);
  const task = useAction();
  return <>
    <Section title={filters.status === 'active' ? 'Contactos ativos' : 'Contactos arquivados'} action={<button onClick={() => setPanel('new')}><Plus size={16} aria-hidden="true" /> Novo contacto</button>}>
      <form className="toolbar" onSubmit={event => { event.preventDefault(); const data = formData(event); setFilters({ q: String(data.q), status: String(data.status), birthMonth: String(data.birthMonth), offset: 0 }); }}>
        <Field label="Pesquisar por nome ou contacto" name="q" defaultValue={filters.q} />
        <Select label="Lista" name="status" defaultValue={filters.status}><option value="active">Ativos</option><option value="archived">Arquivo</option></Select>
        <Select label="Mês de aniversário" name="birthMonth" defaultValue={filters.birthMonth}><option value="">Todos</option>{months.map((label, index) => <option value={index + 1} key={label}>{label}</option>)}</Select>
        <button type="submit"><Search size={16} aria-hidden="true" /> Pesquisar</button>
        <button type="button" className="secondary" onClick={() => setExporting(true)}><Download size={16} aria-hidden="true" /> Excel</button>
      </form>
      <Feedback {...list} />
      {!list.loading && list.data?.length === 0 && <Empty>Nenhum contacto corresponde aos filtros.</Empty>}
      <div className="rows">{list.data?.map(contact => <button key={contact.id} className="record" onClick={() => setPanel(contact.id)}>
        <span className="record-icon" aria-hidden="true"><UserRound size={18} /></span><span><strong>{contact.name}</strong><small>{[contact.phone, contact.birth && civil(contact.birth)].filter(Boolean).join(' · ') || 'Sem dados adicionais'}</small></span>
        <Status status={contact.status} /><span className="record-arrow" aria-hidden="true"><ArrowUpRight size={17} /></span>
      </button>)}</div>
      <div className="actions">{filters.offset > 0 && <button className="secondary" onClick={() => setFilters({ ...filters, offset: filters.offset - 100 })}>Anterior</button>}
      {list.data?.length === 100 && <button className="secondary" onClick={() => setFilters({ ...filters, offset: filters.offset + 100 })}>Seguinte</button>}</div>
    </Section>
    {panel && <Dialog title={panel === 'new' ? 'Novo contacto' : 'Ficha de contacto'} onClose={() => setPanel(null)}>
      <ContactPanel key={panel} id={panel} user={user} changed={id => { list.reload(); setPanel(id); }} />
    </Dialog>}
    {exporting && <Dialog title="Exportar agenda para Excel" onClose={() => setExporting(false)}>
      <p>Lista {filters.status === 'active' ? 'ativa' : 'arquivada'}. Pesquisa {filters.q || 'sem filtro'}. Mês {months[Number(filters.birthMonth) - 1] || 'todos'}.</p>
      <Feedback {...task} /><button disabled={task.busy} onClick={() => void task.run(async () => { await download({ kind: 'contacts', filters, confirm: true }, 'agenda.xlsx'); setExporting(false); })}>Confirmar exportação</button>
    </Dialog>}
  </>;
}
function ContactPanel({ id, user, changed }: { id: string; user: User; changed: (id: string | null) => void }) {
  const record = useLoad<Contact>(id === 'new' ? '' : '/contacts/' + id);
  const contact = record.data;
  const task = useAction();
  const [type, setType] = useState('spouse');
  const [query, setQuery] = useState('');
  const [search, setSearch] = useState('');
  const [password, setPassword] = useState('');
  const [confirmation, setConfirmation] = useState('');
  const options = useLoad<Contact[]>(search ? '/contacts/search' : '', 'POST', { q: search });
  const send = (verb: string) => contact && void task.run(async () => {
    await api('/contacts/' + id + '/' + verb, 'POST', { version: contact.version }); record.reload(); changed(id);
  }, 'Contacto atualizado.');
  if (id !== 'new' && !contact) return <Feedback {...record} />;
  return <>
    <Feedback {...task} />
    {contact && <div className="sheet-meta"><Status status={contact.status} />{contact.deleteOn && <small>Eliminação prevista em {civil(contact.deleteOn)}</small>}</div>}
    <form key={contact?.version ?? 'new'} onSubmit={event => {
      event.preventDefault(); const data = formData(event);
      void task.run(async () => {
        const saved = await api<Contact>(contact ? '/contacts/' + id : '/contacts', contact ? 'PATCH' : 'POST', { ...data, version: contact?.version });
        record.reload(); changed(saved.id);
      }, 'Contacto guardado.');
    }}>
      <div className="form-grid">
        <Field label="Nome completo" name="name" defaultValue={contact?.name} maxLength={160} required />
        <Field label="Telefone" name="phone" type="tel" defaultValue={contact?.phone} required={!contact || !!contact.phone} placeholder="+351" />
        <Field label="E-mail" name="email" type="email" defaultValue={contact?.email} />
        <DateField label="Data de nascimento" name="birth" max={localDate()} defaultValue={contact?.birth} />
        <DateField label="Data de boas-vindas" name="welcomed" max={localDate()} defaultValue={contact?.welcomed} />
        <label className="field span">Notas<textarea name="notes" maxLength={1500} defaultValue={contact?.notes} /></label>
      </div>
      <div className="actions"><button disabled={task.busy}>Guardar contacto</button>
        {contact && <button type="button" className="secondary" disabled={task.busy} onClick={() => send(contact.status === 'active' ? 'archive' : 'reactivate')}>{contact.status === 'active' ? 'Arquivar' : 'Reativar'}</button>}
        {contact?.permission?.allowed && <button type="button" className="secondary" disabled={task.busy} onClick={() => send('withdraw')}>Retirar autorização</button>}
      </div>
    </form>
    {contact && <div className="review">
      <h3>Relações</h3>
      {!contact.relationships?.length && <Empty>Sem relações registadas.</Empty>}
      <ul className="plain-list">{contact.relationships?.map(link => <li key={link.id}><button className="plain" onClick={() => changed(link.contactId)}>{link.name}</button>
        <span>{relations[link.type as keyof typeof relations]}{link.wedding && ' · ' + civil(link.wedding)}</span>
        <button className="secondary" disabled={task.busy} onClick={() => void task.run(async () => { await api('/relationships/' + link.id, 'DELETE'); record.reload(); })}>Remover vínculo</button></li>)}</ul>
      <form className="toolbar" onSubmit={event => { event.preventDefault(); setSearch(query.trim()); }}>
        <Field label="Pesquisar contacto para relacionar" value={query} onChange={event => setQuery(event.target.value)} required /><button className="secondary">Procurar</button>
      </form>
      <Feedback {...options} />
      {search && options.data && <form onSubmit={event => {
        event.preventDefault(); const values = formData(event);
        void task.run(async () => { await api('/relationships', 'POST', { ...values, from: id, type }); record.reload(); setSearch(''); setQuery(''); }, 'Relação guardada.');
      }}>
        <div className="form-grid"><Select label="Contacto relacionado" name="to" required><option value="">Selecione</option>{options.data.filter(item => item.id !== id).map(item =>
          <option value={item.id} key={item.id}>{item.name} {item.phone} {item.birth && civil(item.birth)}</option>)}</Select>
          <Select label="Relação" value={type} onChange={event => setType(event.target.value)}>{Object.entries(relations).map(([value, name]) => <option key={value} value={value}>{name}</option>)}</Select>
          {type === 'spouse' && <DateField label="Data de casamento" name="wedding" max={localDate()} />}
        </div><button disabled={task.busy}>Guardar relação</button>
      </form>}
    </div>}
    {contact && user.role === 'admin' && <details className="review"><summary>Eliminar definitivamente</summary>
      <form onSubmit={event => {
        event.preventDefault();
        void task.run(async () => { await api('/contacts/' + id, 'DELETE', { confirm: id, password }); changed(null); });
      }}>
        <Field label="Escreva ELIMINAR para confirmar" value={confirmation} onChange={event => setConfirmation(event.target.value)} required />
        <Field label="Palavra-passe" type="password" autoComplete="current-password" value={password} onChange={event => setPassword(event.target.value)} required />
        <button className="danger" disabled={task.busy || confirmation !== 'ELIMINAR'}>Eliminar contacto definitivamente</button>
      </form></details>}
  </>;
}

type Welcome = { id: string; name: string; phone: string; at: string; notice: string };
export function Welcomes({ user }: { user: User }) {
  const notice = useLoad<{ version: string; text: string }>('/welcomes/notice');
  const list = useLoad<Welcome[]>(office(user) ? '/welcomes' : '');
  const [selected, setSelected] = useState<Welcome>();
  const task = useAction();
  const duplicates = useLoad<Contact[]>(selected ? '/contacts/search' : '', 'POST', { q: selected?.phone ?? '' });
  return <>
    <Section title="Primeira visita">
      <Feedback {...notice} /><Feedback {...task} />
      {notice.data && <form onSubmit={event => {
        event.preventDefault(); const form = event.currentTarget; const data = formData(event);
        void task.run(async () => {
          await api('/welcomes', 'POST', { name: data.name, phone: data.phone, consent: data.consent === 'on', notice: notice.data?.version });
          form.reset(); list.reload();
        }, 'Pedido de acolhimento recebido.');
      }}>
        <p>O registo de acolhimento é facultativo. A contagem de visitantes é preenchida na ficha do culto.</p>
        <div className="form-grid"><Field label="Nome completo" name="name" required maxLength={160} /><Field label="Telefone" name="phone" type="tel" placeholder="+351" required /></div>
        <p className="muted">{notice.data.text}</p>
        <label className="check"><input name="consent" type="checkbox" required /> A pessoa autorizou o contacto para acolhimento.</label>
        <button disabled={task.busy}>Registar pedido de acolhimento</button>
      </form>}
    </Section>
    {office(user) && <Section title="Pedidos para rever"><Feedback {...list} />
      {list.data?.length === 0 && <Empty>Sem pedidos pendentes.</Empty>}
      <div className="rows">{list.data?.map(row => <button key={row.id} className="record" onClick={() => setSelected(row)}>
        <span className="record-icon" aria-hidden="true"><UserRound size={18} /></span><span><strong>{row.name}</strong><small>{row.phone}</small></span><Status status="pending" /><span className="record-arrow" aria-hidden="true"><ArrowUpRight size={17} /></span></button>)}</div>
    </Section>}
    {selected && <CompleteWelcomeDialog
      welcome={selected}
      duplicates={duplicates}
      task={task}
      onClose={() => setSelected(undefined)}
      onDone={() => { setSelected(undefined); list.reload(); }}
    />}
  </>;
}

function CompleteWelcomeDialog({
  welcome,
  duplicates,
  task,
  onClose,
  onDone,
}: {
  welcome: Welcome;
  duplicates: { data?: Contact[]; error: string; loading: boolean };
  task: ReturnType<typeof useAction>;
  onClose: () => void;
  onDone: () => void;
}) {
  const [contactId, setContactId] = useState('');
  const creatingNew = !contactId;
  return <Dialog title="Concluir acolhimento" onClose={onClose}>
    <p>{welcome.name} · {welcome.phone}</p>
    <p className="muted">Autorização registada na versão {welcome.notice} do aviso.</p>
    <Feedback {...task} /><Feedback {...duplicates} />
    <form onSubmit={event => {
      event.preventDefault();
      const data = formData(event);
      void task.run(async () => {
        await api('/welcomes/' + welcome.id + '/complete', 'POST', data);
        onDone();
      }, 'Acolhimento concluído.');
    }}>
      <Select label="Contacto a confirmar" name="contactId" value={contactId} onChange={event => setContactId(event.target.value)}>
        <option value="">Criar participante ativo</option>
        {duplicates.data?.map(item => <option value={item.id} key={item.id}>{item.name} {item.birth && civil(item.birth)}</option>)}
      </Select>
      {creatingNew ? (
        <div className="form-grid">
          <Field label="Nome completo" name="name" defaultValue={welcome.name} maxLength={160} required />
          <Field label="Telefone" name="phone" type="tel" defaultValue={welcome.phone} placeholder="+351" required />
          <Field label="E-mail" name="email" type="email" />
          <DateField label="Data de nascimento" name="birth" max={localDate()} />
          <DateField label="Data de boas-vindas" name="welcomed" defaultValue={localDate()} max={localDate()} required />
          <label className="field span">Notas<textarea name="notes" maxLength={1500} /></label>
        </div>
      ) : (
        <DateField label="Data de boas-vindas" name="welcomed" defaultValue={localDate()} max={localDate()} required />
      )}
      <div className="actions">
        <button disabled={task.busy}>{creatingNew ? 'Criar participante e concluir' : 'Concluir acolhimento'}</button>
        <button type="button" className="secondary" disabled={task.busy}
          onClick={() => void task.run(async () => {
            await api('/welcomes/' + welcome.id + '/discard', 'POST');
            onDone();
          }, 'Pedido descartado.')}>Descartar pedido</button>
      </div>
    </form>
  </Dialog>;
}
