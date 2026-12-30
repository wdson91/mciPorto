'use client';
import { useState } from 'react';
import { KeyRound, LifeBuoy, Save } from 'lucide-react';
import { api } from '@mci/api-client';
import { Field, Select, Switch } from '@mci/ui';
import { Dialog, Empty, Feedback, Section, Status, civil, formData, roleNames, useAction, useLoad, type Role, type User } from './common';

const tabs = ['Utilizadores', 'Alertas por e-mail', 'Lembretes', 'Configuração', 'Importações', 'Auditoria e tarefas'] as const;
export function Admin() {
  const [tab, setTab] = useState<(typeof tabs)[number]>('Utilizadores');
  return <><div className="tabs admin-tabs" aria-label="Administração">{tabs.map(item => <button key={item} aria-pressed={tab === item} onClick={() => setTab(item)}>{item}</button>)}</div>
    <div key={tab} className="view-stage">{tab === 'Utilizadores' && <Users />}{tab === 'Alertas por e-mail' && <EmailAlerts />}{tab === 'Configuração' && <Settings />}{tab === 'Lembretes' && <Rules />}
    {tab === 'Importações' && <Imports />}{tab === 'Auditoria e tarefas' && <Audit />}</div></>;
}
function Users() {
  const list = useLoad<User[]>('/users');
  const task = useAction();
  const [invite, setInvite] = useState<{ code: string; expires: string }>();
  const [recover, setRecover] = useState<User>();
  const [resetTarget, setResetTarget] = useState<User>();
  return <>
    <Section title="Criar utilizador">
      <Feedback {...task} />
      <form className="toolbar" onSubmit={event => {
        event.preventDefault(); const data = formData(event); const form = event.currentTarget;
        void task.run(async () => {
          await api('/users', 'POST', data);
          form.reset();
          list.reload();
        }, 'Utilizador criado. A pessoa deverá trocar a palavra-passe no primeiro acesso.');
      }}>
        <Field label="Nome" name="name" required />
        <Field label="E-mail" name="email" type="email" required />
        <Select label="Perfil" name="role" defaultValue="assistant">{Object.entries(roleNames).map(([role, name]) => <option value={role} key={role}>{name}</option>)}</Select>
        <Field label="Palavra-passe provisória" name="password" type="password" autoComplete="new-password" minLength={8} maxLength={256} required />
        <button disabled={task.busy}>Criar utilizador</button>
      </form>
      <details className="review">
        <summary>Convidar por código</summary>
        <form className="toolbar" onSubmit={event => {
          event.preventDefault(); const data = formData(event); const form = event.currentTarget;
          void task.run(async () => { setInvite(await api('/users/invitations', 'POST', data)); form.reset(); }, 'Convite criado.');
        }}><Field label="Nome" name="name" required /><Field label="E-mail" name="email" type="email" required />
          <Select label="Perfil" name="role" defaultValue="assistant">{Object.entries(roleNames).map(([role, name]) => <option value={role} key={role}>{name}</option>)}</Select>
          <button className="secondary" disabled={task.busy}>Criar convite</button>
        </form>
        {invite && <div className="notice"><p>Entregue este código por canal privado. Válido até {civil(invite.expires.slice(0, 10))}.</p>
          <code>{invite.code}</code><button className="secondary" onClick={() => void task.run(() => navigator.clipboard.writeText(invite.code), 'Código copiado.')}>Copiar código</button></div>}
      </details>
    </Section>
    <Section title="Contas de acesso"><Feedback {...list} />
      <div className="user-grid">
        {list.data?.map(user => (
          <UserAccountCard
            key={user.id + user.role + user.active + String(user.mustChangePassword)}
            user={user}
            busy={task.busy}
            onSave={(role, active) => void task.run(async () => {
              await api('/users/' + user.id, 'PATCH', { role, active });
              list.reload();
            }, 'Conta atualizada.')}
            onReset={() => setResetTarget(user)}
            onRecover={() => setRecover(user)}
          />
        ))}
      </div>
      {resetTarget && <Dialog title="Redefinir palavra-passe" onClose={() => setResetTarget(undefined)}>
        <p>As sessões de {resetTarget.name} serão encerradas e a pessoa terá de trocar esta palavra-passe no próximo acesso.</p>
        <Feedback {...task} />
        <form onSubmit={event => {
          event.preventDefault(); const values = formData(event);
          void task.run(async () => {
            await api('/users/' + resetTarget.id + '/reset-password', 'POST', {
              password: values.password,
              temporaryPassword: values.temporaryPassword,
            });
            setResetTarget(undefined);
            list.reload();
          }, 'Palavra-passe provisória definida.');
        }}>
          <Field label="Palavra-passe do administrador" name="password" type="password" autoComplete="current-password" required />
          <Field label="Nova palavra-passe provisória" name="temporaryPassword" type="password" autoComplete="new-password" minLength={8} maxLength={256} required />
          <button disabled={task.busy}>Guardar palavra-passe provisória</button>
        </form>
      </Dialog>}
      {recover && <Dialog title="Recuperar acesso" onClose={() => setRecover(undefined)}>
        <p>As sessões de {recover.name} serão encerradas. Entregue o novo código por canal privado.</p>
        <Feedback {...task} />
        <form onSubmit={event => {
          event.preventDefault(); const values = formData(event);
          void task.run(async () => {
            setInvite(await api('/users/' + recover.id + '/recovery', 'POST', { password: values.password, confirm: true }));
            setRecover(undefined);
          }, 'Convite de recuperação criado.');
        }}>
          <Field label="Palavra-passe do administrador" name="password" type="password" autoComplete="current-password" required />
          <button disabled={task.busy}>Criar convite de recuperação</button>
        </form>
      </Dialog>}
    </Section>
  </>;
}
function UserAccountCard({
  user,
  busy,
  onSave,
  onReset,
  onRecover,
}: {
  user: User;
  busy: boolean;
  onSave: (role: Role, active: boolean) => void;
  onReset: () => void;
  onRecover: () => void;
}) {
  const [role, setRole] = useState<Role>(user.role);
  const [active, setActive] = useState(user.active);
  const dirty = role !== user.role || active !== user.active;
  const initials = user.name.trim().split(/\s+/).slice(0, 2).map(part => part[0]?.toUpperCase() ?? '').join('');

  return (
    <form
      className={active ? 'user-card' : 'user-card is-inactive'}
      onSubmit={event => {
        event.preventDefault();
        onSave(role, active);
      }}
    >
      <div className="user-card-head">
        <span className="user-card-avatar" aria-hidden="true">{initials || 'U'}</span>
        <div className="user-card-identity">
          <strong>{user.name}</strong>
          <small>{user.email}</small>
          {user.mustChangePassword && <span className="status pending">Troca de senha pendente</span>}
        </div>
        <div className="user-card-switch">
          <Switch
            checked={active}
            onChange={setActive}
            label={active ? 'Ativa' : 'Desativada'}
            disabled={busy}
          />
        </div>
      </div>

      <div className="user-card-controls">
        <Select
          label="Perfil de acesso"
          name="role"
          value={role}
          onChange={event => setRole(event.target.value as Role)}
          disabled={busy}
        >
          {Object.entries(roleNames).map(([value, name]) => (
            <option value={value} key={value}>{name}</option>
          ))}
        </Select>
      </div>

      <div className="user-card-actions">
        <button
          type="submit"
          className={dirty ? 'btn-pill' : 'btn-pill secondary'}
          disabled={busy || !dirty}
        >
          <Save size={15} aria-hidden="true" />
          Guardar conta
        </button>
        {user.active && (
          <>
            <button type="button" className="btn-pill secondary" disabled={busy} onClick={onReset}>
              <KeyRound size={15} aria-hidden="true" />
              Redefinir senha
            </button>
            <button type="button" className="btn-pill ghost" disabled={busy} onClick={onRecover}>
              <LifeBuoy size={15} aria-hidden="true" />
              Recuperar acesso
            </button>
          </>
        )}
      </div>
    </form>
  );
}

type AlertTopic = 'birthdays' | 'people' | 'forms';
type EmailAlert = { id?: string; label: string; email: string; enabled: boolean; topics: AlertTopic[]; time: string };
const topicLabels: Record<AlertTopic, string> = {
  birthdays: 'Aniversários e casamentos',
  people: 'Pessoas e acolhimento',
  forms: 'Formulários e fichas pendentes',
};
const newEmailAlert = (): EmailAlert => ({ label: '', email: '', enabled: true, topics: ['birthdays', 'forms'], time: '09:00' });

function EmailAlerts() {
  const data = useLoad<{ recipients: EmailAlert[]; smtpConfigured: boolean }>('/email-alerts');
  const [draft, setDraft] = useState<EmailAlert[]>();
  const [preview, setPreview] = useState<{ label: string; subject: string; text: string } | { empty: true; label: string }>();
  const task = useAction();
  const list = draft ?? data.data?.recipients ?? [];
  const update = (index: number, patch: Partial<EmailAlert>) => setDraft(list.map((item, i) => i === index ? { ...item, ...patch } : item));
  const toggleTopic = (index: number, topic: AlertTopic) => {
    const current = list[index].topics;
    const next = current.includes(topic) ? current.filter(item => item !== topic) : [...current, topic];
    update(index, { topics: next });
  };

  return <>
    <Section
      title="E-mails para alertas de pendências"
      action={<button type="button" className="secondary" onClick={() => setDraft([...list, newEmailAlert()])}>Adicionar e-mail</button>}
    >
      <p className="muted">Configure quem recebe resumos automáticos por e-mail sobre aniversários, pedidos de acolhimento e formulários por enviar.</p>
      {data.data && !data.data.smtpConfigured && (
        <p className="notice">O envio automático requer <code>BREVO_API_KEY</code> (ou <code>SMTP_HOST</code>) e <code>MAIL_FROM</code> configurados no servidor. Já pode guardar os destinatários e pré-visualizar as mensagens.</p>
      )}
      {data.data?.smtpConfigured && <p className="notice">Envio de e-mail configurado. Os alertas são enviados automaticamente no horário de Lisboa.</p>}
      <Feedback {...data} /><Feedback {...task} />
      {!list.length && !data.loading && <Empty>Nenhum e-mail configurado para receber alertas.</Empty>}
      <form onSubmit={event => {
        event.preventDefault();
        void task.run(async () => {
          const updated = await api<{ recipients: EmailAlert[]; smtpConfigured: boolean }>('/email-alerts', 'PUT', { recipients: list });
          data.setData(updated);
          setDraft(undefined);
        }, 'Alertas por e-mail guardados.');
      }}>
        {list.map((item, index) => <fieldset className="rule" key={item.id ?? index}>
          <legend>{item.label || `Destinatário ${index + 1}`}</legend>
          <Switch checked={item.enabled} onChange={checked => update(index, { enabled: checked })} label={item.enabled ? 'Ativo' : 'Desativado'} />
          <div className="form-grid">
            <Field label="Cargo ou nome" placeholder="Ex.: Pastor, Secretaria" value={item.label} onChange={event => update(index, { label: event.target.value })} maxLength={80} required />
            <Field label="E-mail" type="email" placeholder="exemplo@mciporto.pt" value={item.email} onChange={event => update(index, { email: event.target.value })} required />
            <Field label="Hora de Lisboa" type="time" value={item.time} onChange={event => update(index, { time: event.target.value })} required />
          </div>
          <p><strong>O que este e-mail recebe</strong></p>
          <div className="check-list">
            {(Object.keys(topicLabels) as AlertTopic[]).map(topic => (
              <label className="check" key={topic}>
                <input type="checkbox" checked={item.topics.includes(topic)} onChange={() => toggleTopic(index, topic)} /> {topicLabels[topic]}
              </label>
            ))}
          </div>
          <div className="actions">
            <button type="button" className="secondary" disabled={task.busy || !item.topics.length} onClick={() => void task.run(async () => {
              const result = await api<{ preview: { subject: string; text: string } | null }>('/email-alerts/preview', 'POST', { label: item.label, topics: item.topics });
              setPreview(result.preview ? { label: item.label || item.email, ...result.preview } : { empty: true, label: item.label || item.email });
            })}>Pré-visualizar</button>
            <button type="button" className="plain" disabled={task.busy} onClick={() => setDraft(list.filter((_, i) => i !== index))}>Remover</button>
          </div>
        </fieldset>)}
        <div className="actions">
          <button disabled={task.busy || data.loading}>Guardar alertas</button>
          <button type="button" className="secondary" disabled={task.busy || data.loading || !data.data?.recipients.length} onClick={() => void task.run(async () => {
            const res = await api<{ queued: number; sent: number; smtpConfigured: boolean }>('/email-alerts/send-now', 'POST');
            if (!res.queued) throw new Error('Sem pendências atuais para os destinatários ativos.');
          }, 'Alertas preparados para envio.')}>Enviar alertas agora</button>
        </div>
      </form>
    </Section>
    {preview && <Dialog title={`Pré-visualização — ${preview.label}`} onClose={() => setPreview(undefined)}>
      {'empty' in preview
        ? <Empty>Não existem pendências atuais nas categorias selecionadas para este destinatário.</Empty>
        : <>
            <p><strong>Assunto:</strong> {preview.subject}</p>
            <pre className="email-preview">{preview.text}</pre>
          </>}
    </Dialog>}
  </>;
}

type SettingsData = { church: string; form: string; formVerified: boolean; pastorPhone: string; noticeVersion: string; notice: string };
function Settings() {
  const settings = useLoad<SettingsData>('/settings');
  const task = useAction();
  return <Section title="Igreja e comunicações"><Feedback {...settings} /><Feedback {...task} />
    {settings.data && <form onSubmit={event => {
      event.preventDefault(); const values = formData(event);
      void task.run(async () => settings.setData(await api('/settings', 'PUT', { ...values, formVerified: values.formVerified === 'on' })), 'Configuração guardada.');
    }}><div className="form-grid">
      <Field label="Igreja local" name="church" defaultValue={settings.data.church} required />
      <Field label="Telefone do pastor" name="pastorPhone" type="tel" defaultValue={settings.data.pastorPhone} />
      <Field label="Formulário semanal" name="form" type="url" defaultValue={settings.data.form} required />
      <Field label="Versão do aviso de privacidade" name="noticeVersion" defaultValue={settings.data.noticeVersion} required />
      <label className="field span">Aviso de privacidade<textarea name="notice" defaultValue={settings.data.notice} required maxLength={4000} /></label>
    </div><label className="check"><input type="checkbox" name="formVerified" defaultChecked={settings.data.formVerified} /> Campos do formulário confirmados com a secretaria</label>
      <button disabled={task.busy}>Guardar configuração</button>
    </form>}
  </Section>;
}
type Rule = { id?: string; enabled: boolean; type: string; frequency: string; time: string; days: number; recipients: string[]; channels: string[] };
const newRule = (): Rule => ({ enabled: true, type: 'both', frequency: 'weekly', time: '09:00', days: 7, recipients: [], channels: ['inApp'] });
function Rules() {
  const data = useLoad<Rule[]>('/notification-rules');
  const users = useLoad<User[]>('/users');
  const [draft, setDraft] = useState<Rule[]>();
  const task = useAction();
  const list = draft ?? data.data ?? [];
  const update = (index: number, patch: Partial<Rule>) => setDraft(list.map((item, i) => i === index ? { ...item, ...patch } : item));
  const toggle = (current: string[], value: string) => current.includes(value) ? current.filter(item => item !== value) : [...current, value];
  return <Section title="Regras de lembretes" action={<button className="secondary" onClick={() => setDraft([...list, newRule()])}>Adicionar regra</button>}>
    <Feedback {...data} /><Feedback {...users} /><Feedback {...task} />
    {!list.length && !data.loading && <Empty>Nenhum lembrete configurado.</Empty>}
    <form onSubmit={event => { event.preventDefault(); void task.run(async () => {
      const updated = await api<Rule[]>('/notification-rules', 'PUT', { rules: list }); data.setData(updated); setDraft(undefined);
    }, 'Regras guardadas.'); }}>
      {list.map((rule, index) => <fieldset className="rule" key={rule.id ?? index}><legend>Lembrete {index + 1}</legend>
        <Switch checked={rule.enabled} onChange={checked => update(index, { enabled: checked })} label={rule.enabled ? 'Ativo' : 'Desativado'} />
        <div className="form-grid">
          <Select label="Datas" value={rule.type} onChange={event => update(index, { type: event.target.value })}><option value="both">Nascimento e casamento</option><option value="birth">Nascimento</option><option value="wedding">Casamento</option></Select>
          <Select label="Frequência" value={rule.frequency} onChange={event => update(index, { frequency: event.target.value })}><option value="monthly">Resumo mensal</option><option value="weekly">Resumo semanal</option><option value="daily">No próprio dia</option><option value="advance">Antecipado</option></Select>
          <Field label="Hora de Lisboa" type="time" value={rule.time} onChange={event => update(index, { time: event.target.value })} required />
          {rule.frequency === 'advance' && <Field label="Dias de antecedência" type="number" min={1} max={60} value={rule.days} onChange={event => update(index, { days: Number(event.target.value) })} required />}
        </div>
        <p>Destinatários</p><div className="check-list">{users.data?.filter(user => user.active && user.role !== 'assistant').map(user => <label className="check" key={user.id}>
          <input type="checkbox" checked={rule.recipients.includes(user.id)} onChange={() => update(index, { recipients: toggle(rule.recipients, user.id) })} /> {user.name} ({roleNames[user.role as Role]})</label>)}</div>
        <div className="check-list">{['inApp','email'].map(channel => <label className="check" key={channel}><input type="checkbox" checked={rule.channels.includes(channel)}
          onChange={() => update(index, { channels: toggle(rule.channels, channel) })} /> {channel === 'email' ? 'E-mail' : 'No sistema'}</label>)}</div>
        <button type="button" className="secondary" onClick={() => setDraft(list.filter((_, i) => index !== i))}>Remover regra</button>
      </fieldset>)}
      <button disabled={task.busy || data.loading}>Guardar regras</button>
    </form>
  </Section>;
}
type ImportRow = { line: number; status: string; issues: string[]; data?: { name?: string; date?: string; birth?: string; phone?: string; counts?: Record<string, number> };
  candidates?: { id: string; label: string; status: string; phone?: string; birth?: string; counts?: Record<string, number> }[] };
type Batch = { id: string; kind: string; total: number; empty: number; at: string; status: string; rows?: ImportRow[]; summary?: Record<string, number> };
function Imports() {
  const [kind, setKind] = useState('contacts');
  const [batch, setBatch] = useState<Batch>();
  const [decisions, setDecisions] = useState<Record<number, { action: string; target?: string }>>({});
  const list = useLoad<Batch[]>('/imports');
  const task = useAction();
  const select = (value: Batch) => { setBatch(value); setDecisions({}); };
  const labels: Record<string, string> = { created: 'Novas', updated: 'Atualizadas', unchanged: 'Inalteradas', skipped: 'Ignoradas' };
  const attendance = (counts: Record<string, number>) => (counts.adults ?? 0) + (counts.roomVolunteers ?? 0) + (counts.auditoriumKids ?? 0) + (counts.mciKids ?? 0) + (counts.visitors ?? 0);
  return <>
    <Section title="Importar planilha"><Feedback {...task} />
      <form className="toolbar" onSubmit={event => { event.preventDefault(); const data = new FormData(event.currentTarget);
        void task.run(async () => { select(await api('/imports', 'POST', data)); list.reload(); });
      }}><Select label="Modelo" name="kind" value={kind} onChange={event => setKind(event.target.value)}><option value="contacts">Agenda de contactos</option><option value="services">Histórico de cultos</option></Select>
        <Field key={kind} label="Ficheiro" name="file" type="file" accept={kind === 'contacts' ? '.xlsm' : '.xlsx'} required /><button disabled={task.busy}>Pré-visualizar importação</button>
      </form>
      <Feedback {...list} /><ul className="plain-list">{list.data?.map(item => <li key={item.id}><button className="plain" onClick={() => void task.run(async () => select(await api('/imports/' + item.id)))}>
        {item.kind === 'contacts' ? 'Agenda' : 'Cultos'} · {civil(item.at.slice(0, 10))}</button><span>{item.total} linhas</span><Status status={item.status} /></li>)}</ul>
    </Section>
    {batch && <Section title="Revisão do lote" action={<Status status={batch.status} />}>
      <p>{batch.total} linhas{batch.kind === 'services' ? ' · ' + batch.empty + ' domingos sem lançamento' : ''}</p>
      {batch.kind === 'services' && batch.status === 'preview' && <p>{batch.rows?.reduce((sum, row) => sum + (row.data?.counts ? attendance(row.data.counts) : 0), 0).toLocaleString('pt-PT')} presenças no ficheiro</p>}
      {batch.summary && <dl className="indicators">{Object.entries(batch.summary).map(([key, count]) => <div key={key}><dt>{labels[key]}</dt><dd>{count}</dd></div>)}</dl>}
      <form onSubmit={event => { event.preventDefault(); const data = formData(event); void task.run(async () => {
        select(await api('/imports/' + batch.id + '/commit', 'POST', { review: data.review === 'on', acceptIssues: data.issues === 'on', decisions })); list.reload();
      }, 'Importação confirmada.'); }}>
        <div className="scroll-table"><table><thead><tr><th>Linha</th><th>Valor principal</th><th>Revisão</th>{batch.status === 'preview' && <th>Decisão</th>}</tr></thead>
          <tbody>{batch.rows?.map(row => <tr key={row.line}><td>{row.line}</td><td>{row.data?.name ?? civil(row.data?.date)}{row.data?.counts && <small>{attendance(row.data.counts)} presenças</small>}{row.data?.birth && <small>{civil(row.data.birth)}</small>}</td>
            <td><Status status={row.status} />{row.issues.map(issue => <small key={issue}>{issue}</small>)}</td>
            {batch.status === 'preview' && <td>{!['unchanged','closed','erased'].includes(row.status) &&
              <select aria-label={'Decisão para a linha ' + row.line} value={decisions[row.line]?.target ?? decisions[row.line]?.action ?? ''}
                onChange={event => { const val = event.target.value; setDecisions(current => ({ ...current, [row.line]: ['create', 'skip'].includes(val)
                  ? { action: val } : val ? { action: 'update', target: val } : { action: row.status === 'new' && !row.issues.length ? 'create' : 'skip' } })); }}>
                <option value="">Predefinida</option><option value="skip">Ignorar</option>
                {(row.status === 'new' || batch.kind === 'contacts') && <option value="create">Criar novo</option>}
                {row.candidates?.map(item => <option key={item.id} value={item.id}>Corrigir {item.label}{item.phone ? ' · ' + item.phone : ''}{item.birth ? ' · ' + civil(item.birth) : ''}{item.counts ? ' · ' + attendance(item.counts) + ' presenças' : ''} ({item.status})</option>)}
              </select>}</td>}
          </tr>)}</tbody></table></div>
        {batch.status === 'preview' && <div className="review"><label className="check"><input name="review" type="checkbox" required /> Confirmei a pré-visualização e as decisões.</label>
          <label className="check"><input name="issues" type="checkbox" /> Importar também linhas novas com avisos, com os dados disponíveis.</label>
          <div className="actions"><button disabled={task.busy}>Confirmar importação</button><button type="button" className="secondary" disabled={task.busy}
            onClick={() => void task.run(async () => select(await api('/imports/' + batch.id + '/refresh', 'POST')))}>Atualizar pré-visualização</button></div></div>}
      </form>
    </Section>}
  </>;
}
function Audit() {
  const [offset, setOffset] = useState(0);
  const audit = useLoad<{ id: string; action: string; actor: string; resourceId: string; at: string }[]>('/audit?offset=' + offset);
  const status = useLoad<{ scheduler?: { date: string }; email: Record<string, number>; backup?: { date: string; status: string } }>('/tasks');
  const emailLabels: Record<string, string> = { queued: 'Em fila', sent: 'Enviados', available: 'Disponíveis no sistema', failed: 'Falhas', sending: 'Em envio', uncertain: 'Para revisão', cancelled: 'Cancelados' };
  return <><Section title="Tarefas do servidor"><Feedback {...status} />{status.data && <dl className="indicators">
    <div><dt>Última execução do agendador</dt><dd>{civil(status.data.scheduler?.date)}</dd></div>
    <div><dt>Última cópia registada</dt><dd>{civil(status.data.backup?.date)} {status.data.backup?.status === 'ok' ? 'Concluída' : status.data.backup ? 'Falhou' : ''}</dd></div>
    {Object.entries(status.data.email).map(([key, count]) => <div key={key}><dt>{emailLabels[key] ?? key}</dt><dd>{count}</dd></div>)}
  </dl>}</Section><Section title="Registos de auditoria"><Feedback {...audit} />
    {audit.data?.length === 0 && <Empty>Sem registos.</Empty>}
    <div className="scroll-table"><table><thead><tr><th>Data</th><th>Ação</th><th>Operador</th><th>Recurso</th></tr></thead><tbody>
      {audit.data?.map(item => <tr key={item.id}><td>{new Date(item.at).toLocaleString('pt-PT', { timeZone: 'Europe/Lisbon' })}</td><td>{item.action}</td><td><code>{item.actor || 'Sistema'}</code></td><td><code>{item.resourceId || '—'}</code></td></tr>)}</tbody></table></div>
    <div className="actions">{offset > 0 && <button className="secondary" onClick={() => setOffset(offset - 100)}>Anterior</button>}
      {audit.data?.length === 100 && <button className="secondary" onClick={() => setOffset(offset + 100)}>Seguinte</button>}</div>
  </Section></>;
}
