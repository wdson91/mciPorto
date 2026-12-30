'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Activity, ArrowRight, ArrowUpRight, Bell, BookOpen, Cake, CalendarDays, CircleUserRound, ClipboardList, Download, House, KeyRound, LogOut, Menu, Plus, Settings2, UserRound, UsersRound, X } from 'lucide-react';
import { api, ApiError } from '@mci/api-client';
import { Field } from '@mci/ui';
import { Admin } from './admin';
import { Agenda, Welcomes } from './agenda';
import { Feedback, Section, localDate, office, roleNames, useAction, useLoad, type User } from './common';
import { Login } from './login';
import { PwaSettingsCard, ReminderPopups, usePwaInstall, useServiceWorker } from './pwa';
import { Birthdays, Notifications, ReportMetrics, Reports, type Report } from './reports';
import { Sheets } from './sheets';

const navigation = {
  home: { title: 'Painel', icon: House }, agenda: { title: 'Agenda', icon: BookOpen }, welcomes: { title: 'Acolhimento', icon: UserRound },
  services: { title: 'Cultos', icon: ClipboardList }, events: { title: 'Eventos', icon: CalendarDays },
  birthdays: { title: 'Aniversários', icon: Cake }, reports: { title: 'Relatórios', icon: Activity },
  notices: { title: 'Avisos', icon: Bell }, admin: { title: 'Administração', icon: Settings2 },
  profile: { title: 'Perfil', icon: CircleUserRound },
};
type View = keyof typeof navigation;
function permitted(user: User): View[] {
  if (user.role === 'assistant') return ['home', 'services', 'events', 'welcomes', 'notices', 'profile'];
  if (user.role === 'pastor') return ['home', 'birthdays', 'reports', 'notices', 'profile'];
  return [...['home', 'agenda', 'welcomes', 'services', 'events', 'birthdays', 'reports', 'notices'] as View[], ...(user.role === 'admin' ? ['admin' as const] : []), 'profile'];
}
function mobileSideTabs(user: User): { left: View[]; right: View } {
  if (user.role === 'assistant') return { left: ['services', 'events'], right: 'welcomes' };
  if (user.role === 'pastor') return { left: ['birthdays', 'reports'], right: 'notices' };
  return { left: ['services', 'agenda'], right: 'reports' };
}
export default function Page() {
  const [user, setUser] = useState<User | null>();
  const [failure, setFailure] = useState('');
  const [retry, setRetry] = useState(0);
  const [view, setView] = useState<View>('home');
  const [create, setCreate] = useState(false);
  const [menu, setMenu] = useState(false);
  const [unreadNotices, setUnreadNotices] = useState(0);
  const heading = useRef<HTMLHeadingElement>(null);
  const task = useAction();
  const { canInstall, install } = usePwaInstall();

  const applyUrlTarget = useCallback((rawUrl: string) => {
    try {
      const parsed = new URL(rawUrl, window.location.origin);
      const targetView = parsed.searchParams.get('view') as View | null;
      if (targetView && targetView in navigation) {
        setView(targetView);
        setCreate(parsed.searchParams.get('create') === '1');
        setMenu(false);
      }
    } catch {
      // ignore malformed URL
    }
  }, []);

  useServiceWorker(applyUrlTarget);

  useEffect(() => {
    applyUrlTarget(window.location.href);
  }, [applyUrlTarget]);
  useEffect(() => {
    let current = true;
    setFailure('');
    api<User>('/me').then(value => { if (current) setUser(value); }).catch(error => {
      if (!current) return;
      if (error instanceof ApiError && error.status === 401) setUser(null);
      else setFailure(error instanceof Error ? error.message : 'Servidor indisponível.');
    });
    const ended = () => { setUser(null); setView('home'); };
    window.addEventListener('mci-session-ended', ended);
    return () => { current = false; window.removeEventListener('mci-session-ended', ended); };
  }, [retry]);
  useEffect(() => {
    if (!menu) return;
    const onKeyDown = (event: KeyboardEvent) => { if (event.key === 'Escape') setMenu(false); };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [menu]);
  const navigate = (next: View, newSheet = false) => {
    setView(next); setCreate(newSheet); setMenu(false);
    window.scrollTo({ top: 0 });
    window.requestAnimationFrame(() => heading.current?.focus());
  };
  if (failure && user === undefined) return <main className="loading"><h1>MCI Porto</h1><Feedback error={failure} /><button onClick={() => setRetry(value => value + 1)}>Tentar novamente</button></main>;
  if (user === undefined) return <main className="loading"><Feedback loading /></main>;
  if (user === null) return <Login onLogin={value => { setUser(value); navigate('home'); }} />;
  if (user.mustChangePassword) return <ForcePasswordChange user={user} onChanged={updated => { setUser(updated); navigate('home'); }} onLogout={() => void task.run(async () => { await api('/auth/logout', 'POST'); setUser(null); navigate('home'); })} />;
  const nav = permitted(user);
  const screen = nav.includes(view) ? view : 'home';
  const sideTabs = mobileSideTabs(user);
  const allPrimary: View[] = ['home', ...sideTabs.left, sideTabs.right];
  const isOverflowActive = !allPrimary.includes(screen) && screen !== 'profile';
  const renderTab = (key: View) => {
    const { icon: Icon, title } = navigation[key];
    const shortTitle = key === 'welcomes' ? 'Acolher' : key === 'birthdays' ? 'Datas' : title;
    return <button key={key} type="button" className="tab-item" aria-label={title} aria-current={screen === key ? 'page' : undefined} onClick={() => navigate(key)}>
      <span className="tab-icon" aria-hidden="true">
        <Icon size={20} strokeWidth={screen === key ? 2.4 : 1.85} />
        {key === 'notices' && unreadNotices > 0 && <span className="tab-dot" aria-hidden="true" />}
      </span>
      <span className="tab-label">{shortTitle}</span>
    </button>;
  };
  return <div className={menu ? 'shell menu-open' : 'shell'}>
    <a className="skip" href="#content">Saltar para o conteúdo</a>
    <div className={menu ? 'mobile-backdrop visible' : 'mobile-backdrop'} aria-hidden="true" onClick={() => setMenu(false)} />
    <aside className="sidebar">
      <button className="brand" onClick={() => navigate('home')}>
        <img className="brand-wordmark-mobile" src="/icons/logo-dark.png" alt="MCI Porto" />
        <span className="mark brand-desktop-mark"><img className="brand-mark-img" src="/icons/mark-dark.png" alt="" aria-hidden="true" /></span>
        <span className="brand-desktop-copy">MCI Porto<small>Agenda e frequência</small></span>
      </button>
      <div className="mobile-header-actions">
        <button type="button" className="mobile-bell" aria-label="Ver avisos" onClick={() => navigate('notices')}>
          <Bell size={18} aria-hidden="true" />
          {unreadNotices > 0 && <span className="bell-dot" aria-hidden="true" />}
        </button>
        <button className="mobile-menu" aria-label={menu ? 'Fechar menu' : 'Menu'} aria-expanded={menu} aria-controls="sections" onClick={() => setMenu(!menu)}>{menu ? <X size={20} aria-hidden="true" /> : <Menu size={20} aria-hidden="true" />}</button>
      </div>
      <nav id="sections" className={menu ? 'expanded' : ''} aria-label="Secções">
        <button type="button" className="mobile-user" onClick={() => navigate('profile')}>
          <span className="avatar" aria-hidden="true">{user.name.trim().slice(0, 1).toUpperCase()}</span>
          <span><strong>{user.name}</strong><small>{roleNames[user.role]}</small></span>
        </button>
        {nav.filter(key => key !== 'profile').map(key => {
          const { icon: Icon, title } = navigation[key];
          return <button key={key} aria-current={screen === key ? 'page' : undefined} onClick={() => navigate(key)}><Icon size={18} aria-hidden="true" /><span>{title}</span>{key === 'notices' && unreadNotices > 0 && <span className="nav-badge" aria-hidden="true">{unreadNotices > 99 ? '99+' : unreadNotices}</span>}</button>;
        })}
        {canInstall && <button className="install-btn" onClick={() => void install()}><Download size={17} aria-hidden="true" />Instalar aplicação</button>}
      </nav>
      <button
        type="button"
        className="account"
        aria-label="Perfil"
        aria-current={screen === 'profile' ? 'page' : undefined}
        onClick={() => navigate('profile')}
      >
        <span className="avatar" aria-hidden="true">{user.name.trim().slice(0, 1).toUpperCase()}<span className="avatar-dot" aria-hidden="true" /></span>
        <span><strong>{user.name}</strong><small>{roleNames[user.role]}</small></span>
      </button>
    </aside>
    <main id="content" className="main">
      <header className="page-head"><div className="head-copy">
        <h1 ref={heading} tabIndex={-1}>{screen === 'home' ? user.role === 'assistant' ? 'Registos de domingo' : 'Painel da igreja' : navigation[screen].title}</h1>
        {screen === 'home' && <p>{new Intl.DateTimeFormat('pt-PT', { dateStyle: 'full', timeZone: 'Europe/Lisbon' }).format(new Date())}</p>}
      </div><button className="notice-button secondary" aria-label="Ver avisos" onClick={() => navigate('notices')}><Bell size={19} aria-hidden="true" />{unreadNotices > 0 && <span className="bell-dot" aria-hidden="true" />}</button></header>
      <Feedback {...task} />
      <div key={screen} className="view-stage">
        {screen === 'home' && <Home user={user} navigate={navigate} />}
        {screen === 'agenda' && <Agenda user={user} />}
        {screen === 'welcomes' && <Welcomes user={user} />}
        {screen === 'services' && <Sheets kind="services" key={'services' + create} user={user} initialCreate={create} />}
        {screen === 'events' && <Sheets kind="events" key={'events' + create} user={user} initialCreate={create} />}
        {screen === 'birthdays' && <Birthdays user={user} />}
        {screen === 'reports' && <Reports user={user} />}
        {screen === 'notices' && <Notifications />}
        {screen === 'profile' && <Profile
          user={user}
          onChanged={setUser}
          onLogout={() => void task.run(async () => { await api('/auth/logout', 'POST'); setUser(null); navigate('home'); })}
          onLogoutAll={() => void task.run(async () => { await api('/auth/logout-all', 'POST'); setUser(null); navigate('home'); })}
          busy={task.busy}
        />}
        {screen === 'admin' && <Admin />}
      </div>
    </main>
    <nav className="mobile-tabbar" aria-label="Atalhos principais">
      {sideTabs.left.map(renderTab)}
      <button
        type="button"
        className={screen === 'home' ? 'tab-center is-active' : 'tab-center'}
        aria-label="Painel"
        aria-current={screen === 'home' ? 'page' : undefined}
        onClick={() => navigate('home')}
      >
        <span className="tab-center-ring" aria-hidden="true">
          <img
            className="fab-mark-img"
            src={screen === 'home' ? '/icons/mark-white.png' : '/icons/mark-dark.png'}
            alt=""
            aria-hidden="true"
          />
        </span>
        <span className="tab-label">Painel</span>
      </button>
      {renderTab(sideTabs.right)}
      <button type="button" className="tab-item" aria-label="Mais secções" aria-expanded={menu} aria-current={isOverflowActive ? 'page' : undefined} onClick={() => setMenu(!menu)}>
        <span className="tab-icon" aria-hidden="true">{menu ? <X size={20} strokeWidth={2.2} /> : <Menu size={20} strokeWidth={1.85} />}</span>
        <span className="tab-label">Menu</span>
      </button>
    </nav>
    <ReminderPopups
      user={user}
      onOpenBirthdays={() => navigate('birthdays')}
      onOpenReports={() => navigate('reports')}
      onUnreadChange={setUnreadNotices}
    />
  </div>;
}

function Profile({
  user,
  onChanged,
  onLogout,
  onLogoutAll,
  busy,
}: {
  user: User;
  onChanged: (user: User) => void;
  onLogout: () => void;
  onLogoutAll: () => void;
  busy: boolean;
}) {
  return <>
    <Section title="A minha conta">
      <div className="profile-summary">
        <span className="profile-avatar" aria-hidden="true">{user.name.trim().slice(0, 1).toUpperCase()}</span>
        <div>
          <strong>{user.name}</strong>
          <small>{user.email}</small>
          <span className="status active">{roleNames[user.role]}</span>
        </div>
      </div>
    </Section>
    <Section title="Alterar palavra-passe">
      <ChangePasswordForm onChanged={onChanged} />
    </Section>
    <PwaSettingsCard />
    <Section title="Sessões de acesso">
      <div className="actions">
        <button className="danger" disabled={busy} onClick={onLogout}><LogOut size={16} aria-hidden="true" /> Terminar sessão</button>
        <button className="secondary" disabled={busy} onClick={onLogoutAll}>Terminar todas as sessões</button>
      </div>
    </Section>
  </>;
}

function ChangePasswordForm({ onChanged, label = 'Guardar nova palavra-passe' }: { onChanged: (user: User) => void; label?: string }) {
  const task = useAction();
  return <>
    <Feedback {...task} />
    <form onSubmit={event => {
      event.preventDefault();
      const form = event.currentTarget;
      const data = Object.fromEntries(new FormData(form).entries());
      void task.run(async () => {
        if (String(data.newPassword) !== String(data.confirmPassword)) throw new Error('As palavras-passe não coincidem.');
        const { user } = await api<{ user: User }>('/auth/password', 'POST', {
          currentPassword: data.currentPassword,
          newPassword: data.newPassword,
        });
        form.reset();
        onChanged(user);
      }, 'Palavra-passe atualizada.');
    }}>
      <Field label="Palavra-passe atual" name="currentPassword" type="password" autoComplete="current-password" required />
      <Field label="Nova palavra-passe" name="newPassword" type="password" autoComplete="new-password" minLength={8} maxLength={256} required />
      <Field label="Confirmar nova palavra-passe" name="confirmPassword" type="password" autoComplete="new-password" minLength={8} maxLength={256} required />
      <button disabled={task.busy}>{label}</button>
    </form>
  </>;
}

function ForcePasswordChange({ user, onChanged, onLogout }: { user: User; onChanged: (user: User) => void; onLogout: () => void }) {
  return <main className="entry">
    <div className="entry-context">
      <div className="entry-glow" aria-hidden="true" />
      <img className="entry-logo" src="/icons/logo-white.png" alt="MCI Porto" />
      <div><p>MCI Porto</p><h1>Agenda e<br />frequência</h1></div>
      <div className="entry-caption"><KeyRound size={17} aria-hidden="true" /> Primeiro acesso</div>
    </div>
    <div className="entry-content">
      <div className="entry-card">
        <div className="entry-form">
          <h2>Definir nova palavra-passe</h2>
          <p className="muted">Olá, {user.name}. Por segurança, altere a palavra-passe provisória antes de continuar.</p>
          <ChangePasswordForm onChanged={onChanged} label="Atualizar e continuar" />
          <div className="entry-links">
            <button className="plain" onClick={onLogout}>Terminar sessão</button>
          </div>
        </div>
      </div>
    </div>
  </main>;
}
function Home({ user, navigate }: { user: User; navigate: (next: View, create?: boolean) => void }) {
  const report = useLoad<Report>(user.role === 'assistant' ? '' : '/reports/weekly?date=' + localDate());
  const services = useLoad<unknown[]>(office(user) ? '/services?status=pending' : '');
  const events = useLoad<unknown[]>(office(user) ? '/events?status=pending' : '');
  const welcomes = useLoad<unknown[]>(office(user) ? '/welcomes' : '');
  const pendingTotal = (services.data?.length ?? 0) + (events.data?.length ?? 0) + (welcomes.data?.length ?? 0);
  return <>
    {user.role !== 'pastor' && (
      <div className="hero-actions">
        <button type="button" className="hero-cta primary" onClick={() => navigate('services', true)}>
          <Plus size={18} strokeWidth={2.4} aria-hidden="true" />
          Registar culto
        </button>
        <button type="button" className="hero-cta neutral" onClick={() => navigate('events', true)}>
          <CalendarDays size={18} aria-hidden="true" />
          Registar evento
        </button>
        <button type="button" className="hero-cta neutral hero-cta-third" onClick={() => navigate('welcomes', false)}>
          <UsersRound size={18} aria-hidden="true" />
          Acolhimento
        </button>
      </div>
    )}
    {office(user) || user.role !== 'assistant' ? (
      <div className={office(user) ? 'home-split' : 'home-single'}>
        {office(user) && (
          <Section
            title="Precisa da sua atenção"
            action={pendingTotal > 0 ? <span className="attention-badge">{pendingTotal === 1 ? '1 pendente' : `${pendingTotal} pendentes`}</span> : undefined}
          >
            <Feedback error={services.error || events.error || welcomes.error} loading={services.loading || events.loading || welcomes.loading} />
            <div className="attention-list">
              {([
                { key: 'services', label: 'Cultos pendentes', desc: 'Aguardam aprovação', icon: ClipboardList, tone: 'teal', result: services },
                { key: 'events', label: 'Eventos pendentes', desc: 'Fichas submetidas', icon: CalendarDays, tone: 'navy', result: events },
                { key: 'welcomes', label: 'Pedidos de acolhimento', desc: 'Primeiras visitas', icon: UsersRound, tone: 'amber', result: welcomes },
              ] as const).map(({ key, label, desc, icon: Icon, tone, result }) => {
                const count = result.data?.length;
                return (
                  <div className="attention-row" key={key} onClick={() => navigate(key)} role="button" tabIndex={0}
                    onKeyDown={event => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); navigate(key); } }}>
                    <span className={'attention-icon ' + tone} aria-hidden="true"><Icon size={19} /></span>
                    <div className="attention-copy">
                      <strong>{label}</strong>
                      <small>{count === undefined ? desc : count === 0 ? 'Tudo em dia' : `${count === 100 ? '100+' : count} · ${desc}`}</small>
                    </div>
                    <span className="attention-btn">
                      Rever <ArrowRight size={14} aria-hidden="true" />
                    </span>
                  </div>
                );
              })}
            </div>
          </Section>
        )}
        {user.role !== 'assistant' && <Birthdays compact user={user} />}
      </div>
    ) : null}
    {user.role !== 'assistant' && <Section title="Esta semana" action={<button className="plain" onClick={() => navigate('reports')}>Relatórios <ArrowRight size={15} aria-hidden="true" /></button>}>
      <Feedback {...report} />{report.data && <ReportMetrics report={report.data} />}
      {report.data?.incomplete && <p className="muted">Há fichas em validação neste período.</p>}
    </Section>}
  </>;
}
