'use client';
import { useState, type CSSProperties } from 'react';
import { ArrowUpRight, Cake, CalendarDays, CheckCircle2, Clipboard, Download, TrendingUp, Users } from 'lucide-react';
import { api, download } from '@mci/api-client';
import { DateField, Field, Select } from '@mci/ui';
import { Dialog, Empty, Feedback, Section, Status, civil, formData, localDate, numberLabel, office, useAction, useLoad, type User } from './common';

import { AnswerList, FormHistory, SubmissionDialog, type Answer, type SubmissionDraft } from './form-history';

const indicatorLabels = { sundayServices: 'Cultos de domingo', adults: 'Adultos sem voluntários', volunteers: 'Voluntários',
  auditoriumKids: 'Crianças no auditório', mciKids: 'Crianças no MCI Kids', visitors: 'Visitantes' };
type Kind = 'weekly' | 'monthly' | 'annual';
type Entry = { date: string; title: string; participants: number };
export type Report = Record<keyof typeof indicatorLabels, number> & {
  church: string; start: string; end: string; attendance: number; services: number; average: number | null;
  incomplete: boolean; events: Entry[]; otherEvents?: Entry[]; eventParticipants: number; impact: number; cmc: number;
  baptisms: { children: number; youth: number; adults: number; minors?: number };
  evolution: { date: string; attendance: number; provisional?: boolean }[]; closed?: boolean; version?: number;
  form?: string; formVerified?: boolean; prefilledForm?: { href: string; notes: string[]; answers: Answer[] }; submission?: { at: string; number: number }; submissionDraft?: SubmissionDraft; needsReview?: boolean;
};
type Version = { number: number; at: string; reopenReason: string; report: Report };
type Birthday = { id: string; date: string; names: string[]; type: 'birth' | 'wedding'; original: string };
const periods = { weekly: 'Semana', monthly: 'Mês', annual: 'Ano' };

function dataLines(report: Report, weekly = false): Answer[] {
  if (weekly && report.prefilledForm) return report.prefilledForm.answers;
  const minorCount = report.baptisms.minors ?? (report.baptisms.children + report.baptisms.youth);
  const attendance = Object.entries(indicatorLabels).map<Answer>(([field, label]) => [label, report[field as keyof typeof indicatorLabels]]);
  if (weekly) return [
    ['Semana', civil(report.start) + ' a ' + civil(report.end)],
    ['Segunda-feira', civil(report.start)], ['Domingo', civil(report.end)], ['MCI Local', report.church],
    ...attendance,
    ...report.events.slice(0, 3).flatMap<Answer>((event, index) => [['Evento ' + (index + 1), event.title], ['Participantes ' + (index + 1), event.participants]]),
    ['Outros eventos', report.otherEvents?.map(event => event.title + ' - ' + event.participants).join('\n') || null],
    ['Participantes no Impacto', report.impact],
    ['Adultos batizados', report.baptisms.adults],
    ['Crianças/Adolescentes Batizados:', minorCount],
    ['Alunos que concluíram o CMC', report.cmc],
  ];
  return [
    ['Igreja local', report.church], ...attendance, ['Participantes em eventos', report.eventParticipants], ['Impacto', report.impact],
    ['Crianças/Adolescentes Batizados:', minorCount],
    ['Batismos (adultos)', report.baptisms.adults], ['Conclusões do CMC', report.cmc],
  ];
}

export function ReportMetrics({ report }: { report: Report }) {
  const items = [
    { label: 'Presenças nos cultos', value: report.services ? numberLabel.format(report.attendance) : 'Sem dados', icon: Users, featured: true },
    { label: 'Cultos aprovados', value: report.services, icon: CheckCircle2 },
    { label: 'Média por culto', value: report.average === null ? '—' : numberLabel.format(report.average), icon: TrendingUp },
    { label: 'Participantes em eventos', value: numberLabel.format(report.eventParticipants), icon: CalendarDays },
  ];
  return <div className="metrics">{items.map(({ label, value, icon: Icon, featured }) =>
    <div key={label} className={featured ? 'metric-card featured' : 'metric-card'}>
      <div className="metric-top"><span>{label}</span><span className="metric-icon" aria-hidden="true"><Icon size={17} /></span></div>
      <strong>{value}</strong>
    </div>)}</div>;
}
export function Reports({ user }: { user: User }) {
  const [kind, setKind] = useState<Kind>('weekly');
  const [day, setDay] = useState(localDate);
  const [modal, setModal] = useState<'close' | 'reopen' | 'export'>();
  const [view, setView] = useState<Version>();
  const [drafts, setDrafts] = useState<Record<string, SubmissionDraft>>({});
  const [confirmation, setConfirmation] = useState<{ start: string; end: string; draft: SubmissionDraft }>();
  const [historyRevision, setHistoryRevision] = useState(0);
  const report = useLoad<Report>('/reports/' + kind + '?date=' + day);
  const versions = useLoad<Version[]>(kind === 'monthly' ? '/months/' + day.slice(0, 7) + '/versions' : '');
  const task = useAction();
  const data = view?.report ?? report.data;
  const draft = data?.submissionDraft;
  const admin = office(user);
  const month = day.slice(0, 7);
  const validDay = (value: string) => { if (value) { setDay(value); setView(undefined); } };
  return <>
    <Section title="Período do relatório">
      <div className="toolbar">
        <div className="tabs" aria-label="Tipo de relatório">{Object.entries(periods).map(([key, label]) =>
          <button key={key} aria-pressed={kind === key} onClick={() => { setKind(key as Kind); setView(undefined); }}>{label}</button>)}</div>
        {kind === 'weekly' && <DateField label="Data na semana" value={day} onValue={validDay} />}
        {kind === 'monthly' && <Field label="Mês" type="month" value={month} onChange={event => validDay(event.target.value && event.target.value + '-01')} />}
        {kind === 'annual' && <Select label="Ano" value={day.slice(0, 4)} onChange={event => validDay(event.target.value + '-01-01')}>
          {Array.from({ length: 41 }, (_, index) => Number(localDate().slice(0, 4)) + 10 - index).map(year => <option key={year}>{year}</option>)}</Select>}
      </div>
      <Feedback {...report} /><Feedback {...task} />
      {data && !report.loading && <>
        <div className="sheet-meta"><strong>{civil(data.start)} a {civil(data.end)}</strong>
          {kind === 'monthly' && <Status status={data.closed || view ? 'closed' : 'open'} />}
          {view && <button className="plain" onClick={() => setView(undefined)}>Voltar ao relatório atual</button>}
        </div>
        {data.incomplete && <Feedback message="Período incompleto. Há fichas que aguardam resolução." />}
        {data.needsReview && <Feedback message="O relatório mudou desde o envio confirmado. Reveja os indicadores e, se necessário, reenvie manualmente." />}
        <ReportMetrics report={data} />
        {admin && <div className="actions">
          <button className="secondary" onClick={() => setModal('export')}><Download size={16} aria-hidden="true" /> Exportar relatório</button>
          {kind === 'monthly' && !view && <button disabled={!data.closed && data.incomplete} onClick={() => setModal(data.closed ? 'reopen' : 'close')}>{data.closed ? 'Reabrir mês' : 'Fechar mês'}</button>}
        </div>}
      </>}
    </Section>
    {data && !report.loading && <>
      <Section title={kind === 'weekly' ? 'Indicadores para a sede' : 'Indicadores do período'}>
        <AnswerList answers={dataLines(data, kind === 'weekly')} />
        {kind === 'weekly' && admin && <div className="actions">
          <button className="secondary" onClick={() => void task.run(() => navigator.clipboard.writeText(dataLines(data, true).filter(([, value]) => value !== null).map(([name, value]) => name + (name === 'Outros eventos' ? ':\n' : name.endsWith(':') ? ' ' : ': ') + value).join('\n')), 'Indicadores copiados.')}><Clipboard size={16} aria-hidden="true" /> Copiar indicadores</button>
          {data.form && <a className="button" href={data.prefilledForm?.href ?? data.form} target="_blank" rel="noreferrer" onClick={() => {
            if (draft) setDrafts(previous => ({ ...previous, [data.start]: draft }));
          }}>
            {data.prefilledForm ? 'Abrir formulário preenchido' : 'Abrir formulário'} <ArrowUpRight size={16} aria-hidden="true" /></a>}
          {draft && <button className="secondary" onClick={() => {
            setConfirmation({ start: data.start, end: data.end, draft: drafts[data.start] ?? draft });
          }}>Enviei</button>}
          {!data.formVerified && <small className="muted">A versão do formulário aguarda confirmação.</small>}
          {data.submission && <small>Último envio registado em {civil(data.submission.at.slice(0, 10))}.</small>}
        </div>}
        {kind === 'weekly' && admin && data.prefilledForm && <div>
          <p>Reveja as respostas no Google Forms antes de enviar.</p>
          {data.prefilledForm.notes.length > 0 && <ul className="list-disc pl-5">{data.prefilledForm.notes.map(note => <li key={note}>{note}</li>)}</ul>}
        </div>}
      </Section>
      {kind === 'weekly' && admin && <FormHistory key={data.start + ':' + historyRevision} week={data.start} />}
      <Section title="Evolução das presenças">
        {!data.evolution.length ? <Empty>Sem dados.</Empty> : <>
          <div className="chart" aria-hidden="true">{data.evolution.map((point, index) => {
            const max = Math.max(1, ...data.evolution.map(item => item.attendance));
            const label = kind === 'annual' ? point.date.slice(5, 7) : civil(point.date).slice(0, 5);
            return <div className="chart-col" key={point.date}>
              <span className="chart-value">{numberLabel.format(point.attendance)}</span>
              <div className="chart-track">
                <i
                  title={`${kind === 'annual' ? point.date.slice(5, 7) + '/' + point.date.slice(0, 4) : civil(point.date)}: ${point.attendance}`}
                  style={{ height: Math.max(4, 100 * point.attendance / max) + '%', '--bar-delay': `${Math.min(index * 28, 360)}ms` } as CSSProperties} />
              </div>
              <span className="chart-label">{label}</span>
            </div>;
          })}</div>
          <table><thead><tr><th>Data</th><th>Presenças</th>{kind === 'annual' && <th>Estado</th>}</tr></thead>
          <tbody>{data.evolution.map(point => <tr key={point.date}><td>{kind === 'annual' ? point.date.slice(5, 7) + '/' + point.date.slice(0, 4) : civil(point.date)}</td><td>{point.attendance}</td>{kind === 'annual' && <td>{point.provisional ? 'Provisório' : 'Fechado'}</td>}</tr>)}</tbody></table>
        </>}
      </Section>
      {kind === 'monthly' && <Section title="Versões do fecho"><Feedback {...versions} />
        {versions.data?.length === 0 && <Empty>O mês ainda não tem versões fechadas.</Empty>}
        <div className="rows">{versions.data?.map((row, i) => <button key={row.number} className="record" onClick={() => { setView(row); window.scrollTo({ top: 0 }); }}><span>
          <strong>Versão {row.number} · {row.report.attendance} presenças</strong><small>{civil(row.at.slice(0, 10))}
          {i > 0 && ' · Diferença para a anterior: ' + (row.report.attendance - versions.data![i - 1].report.attendance)}{row.reopenReason && ' · ' + row.reopenReason}</small></span><ArrowUpRight size={16} aria-hidden="true" /></button>)}</div>
      </Section>}
    </>}
    {confirmation && <SubmissionDialog {...confirmation} onClose={() => setConfirmation(undefined)} onSaved={() => {
      setDrafts(previous => {
        const remaining = { ...previous };
        delete remaining[confirmation.start];
        return remaining;
      });
      setConfirmation(undefined);
      report.reload();
      setHistoryRevision(previous => previous + 1);
    }} />}
    {modal && <Dialog title={modal === 'close' ? 'Fechar mês' : modal === 'reopen' ? 'Reabrir mês' : 'Exportar relatório'} onClose={() => setModal(undefined)}>
      <Feedback {...task} />
      <form onSubmit={event => { event.preventDefault(); const values = formData(event);
        void task.run(async () => {
          if (modal === 'export') {
            await download({ kind, format: values.format, date: day, version: view?.number, confirm: true }, 'relatorio.' + values.format);
          } else await api('/months/' + month + '/' + modal, 'POST', { reason: values.reason });
          setModal(undefined); report.reload(); versions.reload();
        }, modal === 'export' ? 'Exportação concluída.' : 'Registo atualizado.');
      }}>
        {modal === 'close' && <p>As fichas deste mês ficam bloqueadas e uma versão do relatório é guardada.</p>}
        {modal === 'reopen' && <Field label="Justificação" name="reason" maxLength={500} required />}
        {modal === 'export' && <Select label="Formato" name="format"><option value="xlsx">Excel</option><option value="pdf">PDF</option></Select>}
        <button disabled={task.busy}>Confirmar</button>
      </form>
    </Dialog>}
  </>;
}
export function Birthdays({ compact = false, user }: { compact?: boolean; user: User }) {
  const [month, setMonth] = useState(localDate().slice(0, 7));
  const [share, setShare] = useState<{ phone: string; text: string }>();
  const task = useAction();
  const list = useLoad<Birthday[]>('/birthdays?month=' + month);
  return <Section title="Aniversários do mês" action={!compact && user.role !== 'pastor' && <button className="secondary"
    onClick={() => void task.run(async () => setShare(await api('/birthdays/message')))}>Preparar WhatsApp</button>}>
    {!compact && <div className="toolbar"><Field label="Mês" type="month" value={month} onChange={event => { if (event.target.value) setMonth(event.target.value); }} /></div>}
    <Feedback {...list} /><Feedback {...task} />
    {!list.loading && list.data?.length === 0 && <Empty>Sem aniversários neste mês.</Empty>}
    <ul className="plain-list birthday-list">{(compact ? list.data?.slice(0, 5) : list.data)?.map(item => <li key={item.id}>
      <span className="list-icon amber" aria-hidden="true"><Cake size={17} /></span>
      <span className="birthday-copy"><strong>{item.names.join(' e ')}</strong><small>{item.type === 'wedding' ? 'Casamento' : 'Nascimento'}</small></span>
      <time className="date-pill" dateTime={item.date}>{civil(item.date).slice(0, 5)}{item.original !== item.date.slice(5) ? ' (29/02)' : ''}</time></li>)}</ul>
    {share && <Dialog title="Mensagem para o pastor" onClose={() => setShare(undefined)}>
      <p>Destinatário {share.phone}</p><p>{share.text}</p>
      <a className="button" rel="noreferrer" target="_blank" href={'https://wa.me/' + share.phone.replace(/\D/g, '') + '?text=' + encodeURIComponent(share.text)}>Abrir WhatsApp</a>
    </Dialog>}
  </Section>;
}
export function Notifications() {
  const list = useLoad<{ id: string; names: string[]; kind: string; at: string; readAt?: string; entries?: { type: string; date: string; names: string[] }[] }[]>('/notifications');
  const task = useAction();
  const titles: Record<string, string> = { retention: 'Fim do prazo de arquivo', wedding: 'Aniversário de casamento', birth: 'Aniversário',
    weekly: 'Resumo semanal de aniversários', monthly: 'Resumo mensal de aniversários' };
  return <Section title="Avisos recebidos"><Feedback {...list} /><Feedback {...task} />{list.data?.length === 0 && <Empty>Sem avisos.</Empty>}
    <ul className="plain-list">{list.data?.map(item => <li key={item.id} className={item.readAt ? 'notice-row' : 'notice-row is-unread'}><strong>{titles[item.kind]}</strong>
      <span>{civil(item.at.slice(0, 10))}{!item.entries && ' · ' + item.names.join(' e ')}</span>
      {!item.readAt && <button className="secondary" onClick={() => void task.run(async () => {
        await api('/notifications/' + encodeURIComponent(item.id) + '/read', 'POST'); list.reload();
      })}>Marcar como lido</button>}
      {item.entries && <ul className="digest">{item.entries.map((entry, index) => <li key={entry.date + index}>
        {civil(entry.date)} · {entry.names.join(' e ')} · {entry.type === 'wedding' ? 'Casamento' : 'Nascimento'}</li>)}</ul>}</li>)}</ul>
  </Section>;
}
