'use client';
import { useCallback, useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { X } from 'lucide-react';
import { api, ApiError } from '@mci/api-client';
import { Note } from '@mci/ui';
export type Role = 'admin' | 'secretary' | 'assistant' | 'pastor';
export type User = { id: string; name: string; email: string; role: Role; active: boolean; mustChangePassword?: boolean };
export const roleNames: Record<Role, string> = { admin: 'Administrador', secretary: 'Secretaria', assistant: 'Assistente', pastor: 'Pastor' };
export const office = (user: User) => ['admin', 'secretary'].includes(user.role);
export const localDate = () => new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Lisbon', year:'numeric', month:'2-digit', day:'2-digit' }).format(new Date());
export const civil = (value?: string) => value ? value.split('-').reverse().join('/') : '—';
export const numberLabel = new Intl.NumberFormat('pt-PT');
export const errorMessage = (error: unknown) => error instanceof Error ? error.message : 'Não foi possível concluir o pedido.';
export const formData = (event: FormEvent<HTMLFormElement>) => Object.fromEntries(new FormData(event.currentTarget).entries());
export function useLoad<T>(path: string, method = 'GET', payload?: unknown) {
  const serialized = payload === undefined ? undefined : JSON.stringify(payload);
  const [data, setData] = useState<T>();
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(Boolean(path));
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    if (!path) return;
    let active = true;
    setLoading(true);
    setError('');
    api<T>(path, method, serialized ? JSON.parse(serialized) : undefined)
      .then(value => { if (active) setData(value); })
      .catch(error => { if (active) { setData(undefined); setError(errorMessage(error)); } })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [path, method, serialized, revision]);
  return { data, error, loading, reload: () => setRevision(value => value + 1), setData };
}
export function useAction() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [fields, setFields] = useState<string[]>([]);
  const locked = useRef(false);
  const run = useCallback(async (action: () => Promise<unknown>, success = '') => {
    if (locked.current) return false;
    locked.current = true;
    setBusy(true);
    setError(''); setMessage(''); setFields([]);
    try { await action(); setMessage(success); return true; }
    catch (error) {
      setError(errorMessage(error));
      if (error instanceof ApiError) setFields(error.fields);
      return false;
    } finally { locked.current = false; setBusy(false); }
  }, []);
  return { run, busy, error, message, fields };
}
export function Feedback({ error, message, loading }: { error?: string; message?: string; loading?: boolean }) {
  return <>{loading && <p className="notice loading-note" role="status"><span className="spinner" aria-hidden="true" />A carregar…</p>}{error && <Note error>{error}</Note>}{message && <Note>{message}</Note>}</>;
}
export function Section({ title, children, action }: { title: string; children: ReactNode; action?: ReactNode }) {
  return <section className="panel"><div className="section-head"><h2>{title}</h2>{action}</div>{children}</section>;
}
export function Status({ status }: { status: string }) {
  const names: Record<string, string> = { pending: 'Pendente', approved: 'Aprovada', draft: 'Rascunho', returned: 'Devolvida',
    open: 'Aberto', closed: 'Fechado', archived: 'Arquivado', active: 'Ativo', preview: 'Pré-visualização', committed: 'Confirmada',
    new: 'Nova', conflict: 'Em conflito', unchanged: 'Inalterada', expired: 'Expirada', skipped: 'Ignorada', created: 'Criada', updated: 'Atualizada', erased: 'Eliminada' };
  return <span className={'status ' + status}>{names[status] || status}</span>;
}
export function Empty({ children }: { children: ReactNode }) { return <p className="empty">{children}</p>; }
export function Dialog({ title, children, onClose }: { title: string; children: ReactNode; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const node = ref.current;
    node?.showModal();
    return () => { if (node?.open) node.close(); };
  }, []);
  return <dialog ref={ref} aria-label={title} onCancel={event => { event.preventDefault(); onClose(); }}
    onClick={event => { if (event.target === ref.current) onClose(); }}>
    <div className="dialog-handle" aria-hidden="true" />
    <div className="section-head">
      <h2>{title}</h2>
      <button type="button" className="dialog-close secondary" aria-label="Fechar" onClick={onClose}>
        <X size={18} aria-hidden="true" />
      </button>
    </div>
    {children}
  </dialog>;
}
