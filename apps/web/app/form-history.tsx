'use client';
import { useState } from 'react';
import { api } from '@mci/api-client';
import { Field, Select } from '@mci/ui';
import { Dialog, Empty, Feedback, Section, civil, useAction, useLoad } from './common';

export type Answer = [string, string | number | null];
export type SubmissionDraft = { stamp: string; answers: Answer[]; numericFields: number[] };
type Submission = {
  id: string; start: string; end: string; at: string; number: number; authorName: string | null; answers: Answer[] | null;
};
const timeFormat = new Intl.DateTimeFormat('pt-PT', { dateStyle: 'short', timeStyle: 'short', timeZone: 'Europe/Lisbon' });
const submissionTime = (at: string) => timeFormat.format(new Date(at));
const weekLabel = (start: string, end: string) => civil(start) + ' a ' + civil(end);

export function AnswerList({ answers }: { answers: Answer[] }) {
  return <dl className="indicators">{answers.map(([label, value]) => <div key={label}>
    <dt>{label}</dt><dd className="whitespace-pre-line">{value ?? '—'}</dd>
  </div>)}</dl>;
}

export function FormHistory({ week }: { week: string }) {
  const [offset, setOffset] = useState(0);
  const [selectedWeek, setSelectedWeek] = useState(false);
  const [view, setView] = useState<Submission>();
  const history = useLoad<{ entries: Submission[]; more: boolean }>(
    '/reports/weekly/submissions?offset=' + offset + (selectedWeek ? '&date=' + week : ''));
  return <>
    <Section title="Histórico de formulários enviados">
      <div className="toolbar">
        <Select label="Período do histórico" value={selectedWeek ? 'week' : 'all'} onChange={event => {
          setSelectedWeek(event.target.value === 'week'); setOffset(0);
        }}>
          <option value="all">Todas as semanas</option>
          <option value="week">Semana selecionada</option>
        </Select>
      </div>
      <Feedback {...history} />
      {!history.loading && history.data?.entries.length === 0 && <Empty>Ainda não há envios registados neste período.</Empty>}
      <div className="rows">{history.data?.entries.map(item =>
        <button className="record" key={item.id} onClick={() => setView(item)}>
          <span><strong>Semana de {weekLabel(item.start, item.end)}</strong>
            <small>Envio {item.number} · {submissionTime(item.at)}{item.authorName ? ' · ' + item.authorName : ''}</small>
          </span>
          <span className="record-action">Ver respostas</span>
        </button>
      )}</div>
      {(offset > 0 || history.data?.more) && <div className="actions">
        {offset > 0 && <button className="secondary" disabled={history.loading} onClick={() => setOffset(offset - 20)}>Mais recentes</button>}
        {history.data?.more && <button className="secondary" disabled={history.loading} onClick={() => setOffset(offset + 20)}>Mais antigos</button>}
      </div>}
    </Section>
    {view && <Dialog title={'Respostas do envio ' + view.number} onClose={() => setView(undefined)}>
      <p>Semana de {weekLabel(view.start, view.end)}.</p>
      <p className="muted">Confirmado em {submissionTime(view.at)}{view.authorName ? ' por ' + view.authorName : ''}.</p>
      {view.answers ? <AnswerList answers={view.answers} /> : <Empty>Este envio anterior foi registado sem uma cópia das respostas.</Empty>}
    </Dialog>}
  </>;
}

export function SubmissionDialog({ start, end, draft, onClose, onSaved }: {
  start: string; end: string; draft: SubmissionDraft; onClose: () => void; onSaved: () => void;
}) {
  const [key] = useState(() => crypto.randomUUID());
  const [editing, setEditing] = useState(false);
  const [values, setValues] = useState(() => draft.answers.map(([, value]) => value));
  const task = useAction();
  const update = (index: number, value: string) => setValues(current => current.map((entry, i) => i === index ? value : entry));
  const answers: Answer[] = draft.answers.map(([label], index) => [label, values[index] === '' ? null : values[index]]);
  return <Dialog title="Confirmar envio do formulário" onClose={onClose}>
    <p>Semana de {weekLabel(start, end)}. Confirme depois de enviar no Google Forms. Se alterou alguma resposta no Google, ajuste-a aqui antes de guardar.</p>
    <Feedback {...task} />
    <form onSubmit={event => {
      event.preventDefault();
      void task.run(async () => {
        await api('/reports/weekly/submitted', 'POST', { date: start, confirm: true, key, stamp: draft.stamp, values });
        onSaved();
      });
    }}>
      {editing ? <fieldset disabled={task.busy}><div className="form-grid">
        {answers.map(([label, value], index) => label === 'Outros eventos'
          ? <label className="field span" key={label}>{label}<textarea value={value ?? ''} maxLength={24000}
            onChange={event => update(index, event.target.value)} /></label>
          : <Field key={label} label={label}
            inputMode={draft.numericFields.includes(index) ? 'numeric' : 'text'} pattern={draft.numericFields.includes(index) ? '[0-9]+' : undefined}
            maxLength={draft.numericFields.includes(index) ? 16 : 400} value={value ?? ''} onChange={event => update(index, event.target.value)} />)}
      </div></fieldset> : <AnswerList answers={answers} />}
      <div className="actions">
        <button disabled={task.busy}>Confirmar que enviei</button>
        <button type="button" className="secondary" disabled={task.busy} onClick={() => setEditing(!editing)}>
          {editing ? 'Rever respostas' : 'Ajustar respostas'}
        </button>
      </div>
    </form>
  </Dialog>;
}
