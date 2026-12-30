'use client';
import { useState } from 'react';
import { BookOpen, Church } from 'lucide-react';
import { Field } from '@mci/ui';
import { api } from '@mci/api-client';
import { Feedback, formData, useAction, type User } from './common';

export function Login({ onLogin }: { onLogin: (user: User) => void }) {
  const [invitation, setInvitation] = useState(false);
  const task = useAction();
  return <main className="entry">
    <div className="entry-context">
      <div className="entry-glow" aria-hidden="true" />
      <span className="mark"><Church size={23} aria-hidden="true" /></span>
      <div><p>MCI Porto</p><h1>Agenda e<br />frequência</h1></div>
      <div className="entry-caption"><BookOpen size={17} aria-hidden="true" /> Área de trabalho da igreja</div>
    </div>
    <div className="entry-content">
      <div className="entry-card">
        <div className="entry-form">
          <h2>{invitation ? 'Aceitar convite' : 'Iniciar sessão'}</h2>
          <Feedback {...task} />
          <form key={String(invitation)} onSubmit={event => {
            event.preventDefault();
            const data = formData(event);
            void task.run(async () => {
              const { user } = await api<{ user: User }>(invitation ? '/auth/enroll' : '/auth/login', 'POST', data);
              onLogin(user);
            });
          }}>
            {invitation
              ? <Field label="Código de convite" name="code" autoComplete="off" required />
              : <Field label="E-mail" name="email" type="email" autoComplete="username" required />}
            <Field label="Palavra-passe" name="password" type="password" autoComplete={invitation ? 'new-password' : 'current-password'}
              minLength={invitation ? 12 : undefined} maxLength={256} required />
            <button disabled={task.busy}>{invitation ? 'Guardar e entrar' : 'Entrar'}</button>
          </form>
          <div className="entry-links">
            <button className="plain" disabled={task.busy} onClick={() => setInvitation(!invitation)}>{invitation ? 'Voltar à entrada' : 'Tenho um convite'}</button>
          </div>
        </div>
      </div>
    </div>
  </main>;
}
