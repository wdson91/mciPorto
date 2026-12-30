'use client';
import { useEffect, useState, type InputHTMLAttributes, type ReactNode, type SelectHTMLAttributes } from 'react';
export function Field({ label, ...props }: InputHTMLAttributes<HTMLInputElement> & { label: string }) {
  return <label className="field">{label}<input lang={props.type === 'month' || props.type === 'time' ? 'pt-PT' : undefined} {...props} /></label>;
}
export function Select({ label, children, ...props }: SelectHTMLAttributes<HTMLSelectElement> & { label: string; children: ReactNode }) {
  return <label className="field">{label}<select {...props}>{children}</select></label>;
}
export function Note({ children, error = false }: { children: ReactNode; error?: boolean }) {
  return <p className={error ? 'notice error' : 'notice'} role={error ? 'alert' : 'status'}>{children}</p>;
}

export function Switch({
  checked,
  onChange,
  label,
  disabled = false,
  id,
}: {
  checked: boolean;
  onChange: (checked: boolean) => void;
  label: string;
  disabled?: boolean;
  id?: string;
}) {
  return (
    <button
      id={id}
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      className={checked ? 'switch-control is-on' : 'switch-control'}
      onClick={() => onChange(!checked)}
    >
      <span className="switch-track" aria-hidden="true">
        <span className="switch-thumb" />
      </span>
      <span className="switch-text">{label}</span>
    </button>
  );
}

function asCivil(iso?: string) {
  return iso ? iso.split('-').reverse().join('/') : '';
}
function asIso(value: string) {
  if (!/^\d{2}\/\d{2}\/\d{4}$/.test(value)) return '';
  const iso = value.split('/').reverse().join('-');
  const instant = new Date(iso + 'T00:00:00Z');
  return iso >= '1900-01-01' && iso <= '9998-12-31' && Number.isFinite(+instant) && instant.toISOString().slice(0, 10) === iso ? iso : '';
}
export function DateField({ label, name, value, defaultValue, max, required, onValue }: {
  label: string; name?: string; value?: string; defaultValue?: string; max?: string; required?: boolean; onValue?: (value: string) => void;
}) {
  const [shown, setShown] = useState(asCivil(value ?? defaultValue));
  const iso = asIso(shown);
  useEffect(() => { if (value !== undefined) setShown(asCivil(value)); }, [value]);
  return <label className="field">{label}
    <input type="text" inputMode="numeric" placeholder="DD/MM/AAAA" required={required}
      value={shown} onChange={event => {
        const digits = event.target.value.replace(/\D/g, '').slice(0, 8);
        const formatted = [digits.slice(0, 2), digits.slice(2, 4), digits.slice(4)].filter(Boolean).join('/');
        const date = asIso(formatted);
        const valid = date && (!max || date <= max);
        event.target.setCustomValidity(!formatted || valid ? '' : max && date > max ? 'A data não pode estar no futuro.' : 'Indique uma data válida em DD/MM/AAAA.');
        setShown(formatted);
        if (!formatted || valid) onValue?.(date);
      }} />
    {name && <input type="hidden" name={name} value={iso} />}
  </label>;
}
