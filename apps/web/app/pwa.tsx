'use client';
import { useCallback, useEffect, useState } from 'react';
import { Bell, BellOff, BellRing, Cake, ClipboardList, Download, Send, Smartphone, X } from 'lucide-react';
import { api } from '@mci/api-client';
import { Feedback, Section, civil, useAction, type User } from './common';

type BirthdayItem = { id: string; date: string; names: string[]; type: 'birth' | 'wedding'; original: string };
type WeeklyFormItem = { start: string; end: string; status: 'pending' | 'needs_review'; attendance: number; services: number; incomplete: boolean };
export type TodayReminders = {
  today: string;
  birthdaysToday: BirthdayItem[];
  birthdaysUpcoming: BirthdayItem[];
  weeklyForm: WeeklyFormItem | null;
  unreadNotices: number;
};

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

function urlBase64ToUint8Array(base64String: string) {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const rawData = window.atob(base64);
  const output = new Uint8Array(rawData.length);
  for (let i = 0; i < rawData.length; i++) output[i] = rawData.charCodeAt(i);
  return output;
}

function readDismissed(): Set<string> {
  try {
    const raw = window.localStorage.getItem('mci-dismissed-reminders');
    if (!raw) return new Set();
    const list = JSON.parse(raw);
    return Array.isArray(list) ? new Set(list) : new Set();
  } catch {
    return new Set();
  }
}

function writeDismissed(keys: Set<string>) {
  try {
    window.localStorage.setItem('mci-dismissed-reminders', JSON.stringify([...keys].slice(-40)));
  } catch {
    // ignore storage quota errors
  }
}

function wasNotified(key: string): boolean {
  try {
    const raw = window.localStorage.getItem('mci-notified-reminders');
    const list = raw ? JSON.parse(raw) : [];
    return Array.isArray(list) && list.includes(key);
  } catch {
    return false;
  }
}

function markNotified(key: string) {
  try {
    const raw = window.localStorage.getItem('mci-notified-reminders');
    const list = raw && Array.isArray(JSON.parse(raw)) ? JSON.parse(raw) : [];
    if (!list.includes(key)) list.push(key);
    window.localStorage.setItem('mci-notified-reminders', JSON.stringify(list.slice(-40)));
  } catch {
    // ignore storage quota errors
  }
}

async function registerServiceWorker(): Promise<ServiceWorkerRegistration | null> {
  if (typeof window === 'undefined' || !('serviceWorker' in navigator)) return null;
  try {
    return await navigator.serviceWorker.register('/sw.js', { scope: '/' });
  } catch {
    return null;
  }
}

export function useServiceWorker(onNavigateUrl?: (url: string) => void) {
  useEffect(() => {
    void registerServiceWorker();
    if (!('serviceWorker' in navigator)) return;
    const onMessage = (event: MessageEvent) => {
      if (event.data?.type === 'mci-navigate' && typeof event.data.url === 'string') {
        onNavigateUrl?.(event.data.url);
      }
    };
    navigator.serviceWorker.addEventListener('message', onMessage);
    return () => navigator.serviceWorker.removeEventListener('message', onMessage);
  }, [onNavigateUrl]);
}

export function usePwaInstall() {
  const [promptEvent, setPromptEvent] = useState<BeforeInstallPromptEvent | null>(null);
  const [isInstalled, setIsInstalled] = useState(false);
  const [isIos, setIsIos] = useState(false);

  useEffect(() => {
    const standalone = window.matchMedia('(display-mode: standalone)').matches
      || Boolean((window.navigator as Navigator & { standalone?: boolean }).standalone);
    setIsInstalled(standalone);
    setIsIos(/iPad|iPhone|iPod/.test(window.navigator.userAgent) && !('MSStream' in window));

    const onBeforeInstall = (event: Event) => {
      event.preventDefault();
      setPromptEvent(event as BeforeInstallPromptEvent);
    };
    const onInstalled = () => {
      setIsInstalled(true);
      setPromptEvent(null);
    };
    window.addEventListener('beforeinstallprompt', onBeforeInstall);
    window.addEventListener('appinstalled', onInstalled);
    return () => {
      window.removeEventListener('beforeinstallprompt', onBeforeInstall);
      window.removeEventListener('appinstalled', onInstalled);
    };
  }, []);

  const install = useCallback(async () => {
    if (!promptEvent) return false;
    await promptEvent.prompt();
    const { outcome } = await promptEvent.userChoice;
    setPromptEvent(null);
    return outcome === 'accepted';
  }, [promptEvent]);

  return { canInstall: Boolean(promptEvent) && !isInstalled, install, isInstalled, isIos };
}

export function usePushNotifications() {
  const [supported, setSupported] = useState(false);
  const [permission, setPermission] = useState<NotificationPermission>('default');
  const [subscribed, setSubscribed] = useState(false);
  const task = useAction();

  useEffect(() => {
    const ok = typeof window !== 'undefined' && 'Notification' in window && 'serviceWorker' in navigator;
    setSupported(ok);
    if (!ok) return;
    setPermission(Notification.permission);
    if ('PushManager' in window) {
      navigator.serviceWorker.ready.then(async reg => {
        const sub = await reg.pushManager.getSubscription();
        setSubscribed(Boolean(sub));
      }).catch(() => {});
    }
  }, []);

  const enable = useCallback(() => task.run(async () => {
    if (!supported) throw new Error('Este navegador não suporta notificações.');
    const result = await Notification.requestPermission();
    setPermission(result);
    if (result !== 'granted') {
      throw new Error('Permissão de notificações recusada no navegador.');
    }
    const reg = (await registerServiceWorker()) ?? (await navigator.serviceWorker.ready);
    if ('PushManager' in window && reg.pushManager) {
      const { publicKey } = await api<{ publicKey: string }>('/push/public-key');
      let sub = await reg.pushManager.getSubscription();
      if (!sub) {
        sub = await reg.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: urlBase64ToUint8Array(publicKey),
        });
      }
      await api('/push/subscribe', 'POST', sub.toJSON());
      setSubscribed(true);
    }
  }, 'Notificações ativadas neste dispositivo.'), [supported, task]);

  const disable = useCallback(() => task.run(async () => {
    if ('serviceWorker' in navigator && 'PushManager' in window) {
      const reg = await navigator.serviceWorker.ready;
      const sub = await reg.pushManager.getSubscription();
      if (sub) {
        await api('/push/unsubscribe', 'POST', { endpoint: sub.endpoint }).catch(() => {});
        await sub.unsubscribe().catch(() => {});
      }
    }
    setSubscribed(false);
  }, 'Notificações push desativadas neste dispositivo.'), [task]);

  const sendTest = useCallback(() => task.run(async () => {
    if (subscribed) {
      const { sent } = await api<{ sent: number }>('/push/test', 'POST');
      if (sent > 0) return;
    }
    if (supported && Notification.permission === 'granted') {
      const reg = await navigator.serviceWorker.ready;
      await reg.showNotification('MCI Porto · Notificação ativa', {
        body: 'Os lembretes de aniversários e formulário semanal estão a funcionar.',
        icon: '/icons/icon-192.png',
        badge: '/icons/icon-192.png',
        tag: 'mci-test',
        data: { url: '/?view=notices' },
      });
      return;
    }
    throw new Error('Ative as notificações primeiro para testar.');
  }, 'Notificação de teste enviada.'), [subscribed, supported, task]);

  return { supported, permission, subscribed, enable, disable, sendTest, task };
}

export function ReminderPopups({
  user,
  onOpenBirthdays,
  onOpenReports,
  onUnreadChange,
}: {
  user: User;
  onOpenBirthdays: () => void;
  onOpenReports: () => void;
  onUnreadChange: (count: number) => void;
}) {
  const [reminders, setReminders] = useState<TodayReminders | null>(null);
  const [dismissed, setDismissed] = useState<Set<string>>(() => new Set());

  useEffect(() => {
    setDismissed(readDismissed());
  }, []);

  const refresh = useCallback(async () => {
    try {
      const data = await api<TodayReminders>('/reminders/today');
      setReminders(data);
      onUnreadChange(data.unreadNotices);

      if (typeof window !== 'undefined' && 'Notification' in window && Notification.permission === 'granted' && 'serviceWorker' in navigator) {
        const reg = await navigator.serviceWorker.getRegistration();
        if (reg) {
          if (data.birthdaysToday.length > 0) {
            const key = `birth:${user.id}:${data.today}:${data.birthdaysToday.length}`;
            if (!wasNotified(key)) {
              markNotified(key);
              const names = data.birthdaysToday.slice(0, 3).map(item => item.names.join(' e ')).join(', ');
              void reg.showNotification('Aniversários de hoje', {
                body: data.birthdaysToday.length === 1 ? `Hoje celebra-se ${names}!` : `${data.birthdaysToday.length} celebrações hoje: ${names}.`,
                icon: '/icons/icon-192.png',
                badge: '/icons/icon-192.png',
                tag: 'mci-birth-today-' + data.today,
                data: { url: '/?view=birthdays' },
              }).catch(() => {});
            }
          }
          if (data.weeklyForm) {
            const key = `weekly:${user.id}:${data.today}:${data.weeklyForm.start}:${data.weeklyForm.status}`;
            if (!wasNotified(key)) {
              markNotified(key);
              void reg.showNotification(
                data.weeklyForm.status === 'needs_review' ? 'Formulário semanal alterado' : 'Enviar formulário semanal',
                {
                  body: data.weeklyForm.status === 'needs_review'
                    ? `As fichas da semana ${civil(data.weeklyForm.start)}–${civil(data.weeklyForm.end)} mudaram após o envio.`
                    : `Semana ${civil(data.weeklyForm.start)} a ${civil(data.weeklyForm.end)} aguarda envio à sede.`,
                  icon: '/icons/icon-192.png',
                  badge: '/icons/icon-192.png',
                  tag: 'mci-weekly-form-' + data.weeklyForm.start,
                  data: { url: '/?view=reports' },
                },
              ).catch(() => {});
            }
          }
        }
      }
    } catch {
      // silent background reminder check
    }
  }, [onUnreadChange, user.id]);

  useEffect(() => {
    void refresh();
    const timer = window.setInterval(() => void refresh(), 15 * 60 * 1000);
    const onVisible = () => { if (document.visibilityState === 'visible') void refresh(); };
    window.addEventListener('focus', onVisible);
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('focus', onVisible);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [refresh]);

  if (!reminders) return null;

  const dismiss = (key: string) => {
    const next = new Set(dismissed);
    next.add(key);
    setDismissed(next);
    writeDismissed(next);
  };

  const birthKey = `birth:${user.id}:${reminders.today}`;
  const weeklyKey = reminders.weeklyForm ? `weekly:${user.id}:${reminders.today}:${reminders.weeklyForm.start}:${reminders.weeklyForm.status}` : '';
  const showBirth = reminders.birthdaysToday.length > 0 && !dismissed.has(birthKey);
  const showWeekly = Boolean(reminders.weeklyForm) && !dismissed.has(weeklyKey);

  if (!showBirth && !showWeekly) return null;

  return (
    <div className="reminder-stack" role="region" aria-label="Lembretes de hoje">
      {showBirth && (
        <div className="reminder-card amber" role="status">
          <span className="reminder-icon amber" aria-hidden="true"><Cake size={20} /></span>
          <div className="reminder-body">
            <strong>
              {reminders.birthdaysToday.length === 1
                ? (reminders.birthdaysToday[0].type === 'wedding' ? 'Aniversário de casamento hoje' : 'Aniversário hoje')
                : `${reminders.birthdaysToday.length} aniversários hoje`}
            </strong>
            <p>
              {reminders.birthdaysToday.slice(0, 3).map(item =>
                item.names.join(' e ') + (item.type === 'wedding' ? ' (casamento)' : ''),
              ).join(', ')}
              {reminders.birthdaysToday.length > 3 ? ` e mais ${reminders.birthdaysToday.length - 3}` : ''}
            </p>
            <div className="reminder-actions">
              <button className="reminder-cta" onClick={() => { dismiss(birthKey); onOpenBirthdays(); }}>
                Ver aniversários
              </button>
              <button className="plain reminder-later" onClick={() => dismiss(birthKey)}>Mais tarde</button>
            </div>
          </div>
          <button className="reminder-close" aria-label="Fechar lembrete de aniversários" onClick={() => dismiss(birthKey)}>
            <X size={16} aria-hidden="true" />
          </button>
        </div>
      )}
      {showWeekly && reminders.weeklyForm && (
        <div className="reminder-card teal" role="status">
          <span className="reminder-icon teal" aria-hidden="true"><ClipboardList size={20} /></span>
          <div className="reminder-body">
            <strong>
              {reminders.weeklyForm.status === 'needs_review'
                ? 'Formulário semanal precisa de revisão'
                : 'Enviar formulário semanal à sede'}
            </strong>
            <p>
              Semana de {civil(reminders.weeklyForm.start)} a {civil(reminders.weeklyForm.end)}
              {reminders.weeklyForm.services > 0 ? ` · ${reminders.weeklyForm.attendance} presenças` : ''}
            </p>
            <div className="reminder-actions">
              <button className="reminder-cta" onClick={() => { dismiss(weeklyKey); onOpenReports(); }}>
                <Send size={14} aria-hidden="true" /> Abrir relatório
              </button>
              <button className="plain reminder-later" onClick={() => dismiss(weeklyKey)}>Mais tarde</button>
            </div>
          </div>
          <button className="reminder-close" aria-label="Fechar lembrete do formulário semanal" onClick={() => dismiss(weeklyKey)}>
            <X size={16} aria-hidden="true" />
          </button>
        </div>
      )}
    </div>
  );
}

export function PwaSettingsCard() {
  const { canInstall, install, isInstalled, isIos } = usePwaInstall();
  const push = usePushNotifications();

  return (
    <Section title="Aplicação e notificações push">
      <Feedback {...push.task} />
      <div className="pwa-grid">
        <div className="pwa-tile">
          <span className="list-icon" aria-hidden="true"><Smartphone size={18} /></span>
          <div>
            <strong>Instalar no telemóvel ou computador</strong>
            <small>
              {isInstalled
                ? 'Já está a usar a aplicação instalada.'
                : canInstall
                  ? 'Instale para acesso rápido e visual nativo em ecrã inteiro.'
                  : isIos
                    ? 'No Safari, toque em Partilhar e escolha «Adicionar ao ecrã principal».'
                    : 'No menu do navegador, escolha «Instalar aplicação» ou «Adicionar ao ecrã principal».'}
            </small>
          </div>
          {canInstall && (
            <button onClick={() => void install()}>
              <Download size={16} aria-hidden="true" /> Instalar
            </button>
          )}
        </div>

        <div className="pwa-tile">
          <span className="list-icon amber" aria-hidden="true">
            {push.permission === 'granted' ? <BellRing size={18} /> : <Bell size={18} />}
          </span>
          <div>
            <strong>Lembretes em popup (aniversários e formulário)</strong>
            <small>
              {!push.supported
                ? 'Este navegador não suporta notificações push.'
                : push.permission === 'denied'
                  ? 'Bloqueado no navegador. Autorize as notificações nas definições do site.'
                  : push.subscribed || push.permission === 'granted'
                    ? 'Ativo neste dispositivo. Receberá avisos de aniversários e do envio semanal.'
                    : 'Receba popups no dispositivo mesmo com a aplicação fechada.'}
            </small>
          </div>
          {push.supported && push.permission !== 'denied' && (
            <div className="actions">
              {!(push.subscribed || push.permission === 'granted') ? (
                <button disabled={push.task.busy} onClick={() => void push.enable()}>
                  <BellRing size={16} aria-hidden="true" /> Ativar notificações
                </button>
              ) : (
                <>
                  <button className="secondary" disabled={push.task.busy} onClick={() => void push.sendTest()}>
                    Testar notificação
                  </button>
                  <button className="plain" disabled={push.task.busy} onClick={() => void push.disable()}>
                    <BellOff size={15} aria-hidden="true" /> Desativar
                  </button>
                </>
              )}
            </div>
          )}
        </div>
      </div>
    </Section>
  );
}
