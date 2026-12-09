'use client';

import React, { useEffect, useState } from 'react';
import { Bell, BellOff, Mail, Check, Loader2 } from 'lucide-react';
import { useTheme } from '@/context/ThemeContext';
import { useAuth } from '@/context/AuthContext';

interface LiveNotifyWidgetProps {
  sessionId?: string | null;
  vapidPublicKey?: string | null;
  language?: 'bg' | 'en';
}

function urlBase64ToUint8Array(base64String: string): Uint8Array {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const rawData = window.atob(base64);
  const outputArray = new Uint8Array(rawData.length);
  for (let i = 0; i < rawData.length; ++i) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

export default function LiveNotifyWidget({
  sessionId,
  vapidPublicKey,
  language = 'bg',
}: LiveNotifyWidgetProps) {
  const { theme } = useTheme();
  const { user, isAuthenticated } = useAuth();

  const [pushSupported, setPushSupported] = useState(false);
  const [pushSubscribed, setPushSubscribed] = useState(false);
  const [pushBusy, setPushBusy] = useState(false);
  const [pushEndpoint, setPushEndpoint] = useState<string | null>(null);

  const [email, setEmail] = useState('');
  const [emailBusy, setEmailBusy] = useState(false);
  const [emailSaved, setEmailSaved] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);

  useEffect(() => {
    if (isAuthenticated && user?.email && !email) {
      setEmail(user.email);
    }
  }, [isAuthenticated, user?.email, email]);

  useEffect(() => {
    if (
      typeof window !== 'undefined' &&
      'serviceWorker' in navigator &&
      'PushManager' in window &&
      'Notification' in window
    ) {
      setPushSupported(true);
      navigator.serviceWorker.ready
        .then((reg) => reg.pushManager.getSubscription())
        .then((sub) => {
          if (sub) {
            setPushSubscribed(true);
            setPushEndpoint(sub.endpoint);
          }
        })
        .catch(() => {});
    }
  }, []);

  const handleTogglePush = async () => {
    if (!pushSupported) return;
    setPushBusy(true);
    setFeedback(null);

    try {
      const registration =
        (await navigator.serviceWorker.getRegistration('/sw.js')) ||
        (await navigator.serviceWorker.register('/sw.js'));

      if (pushSubscribed) {
        const existing = await registration.pushManager.getSubscription();
        const endpointToRemove = existing?.endpoint || pushEndpoint;
        if (existing) {
          await existing.unsubscribe();
        }
        if (endpointToRemove) {
          await fetch('/api/live/notifications/unsubscribe', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ endpoint: endpointToRemove }),
          });
        }
        setPushSubscribed(false);
        setPushEndpoint(null);
        localStorage.removeItem('modabox_live_subscribed');
        setFeedback(
          language === 'bg'
            ? 'Известията в браузъра са изключени.'
            : 'Browser push notifications disabled.'
        );
        return;
      }

      if (!vapidPublicKey) {
        setFeedback(
          language === 'bg'
            ? 'Push известията предстои да бъдат активирани. Абонирайте се по имейл по-долу.'
            : 'Push notifications are not yet configured. Use email reminders below.'
        );
        return;
      }

      const permission = await Notification.requestPermission();
      if (permission !== 'granted') {
        setFeedback(
          language === 'bg'
            ? 'Разрешението за известия беше отказано в браузъра.'
            : 'Browser notification permission was denied.'
        );
        return;
      }

      const subscription = await registration.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: urlBase64ToUint8Array(vapidPublicKey) as BufferSource,
      });

      const json = subscription.toJSON();
      const res = await fetch('/api/live/notifications/subscribe', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          channel: 'web_push',
          sessionId: sessionId || null,
          userId: isAuthenticated && user?.id ? user.id : null,
          subscription: {
            endpoint: json.endpoint,
            keys: {
              p256dh: json.keys?.p256dh,
              auth: json.keys?.auth,
            },
          },
        }),
      });

      const data = await res.json();
      if (!res.ok || !data.success) {
        setFeedback(data.error || 'Could not save subscription');
        return;
      }

      setPushSubscribed(true);
      setPushEndpoint(subscription.endpoint);
      localStorage.setItem('modabox_live_subscribed', '1');
      setFeedback(
        language === 'bg'
          ? 'Готово! Ще получите известие, когато започне LIVE.'
          : 'Subscribed! You will be alerted as soon as we go LIVE.'
      );
    } catch {
      setFeedback(
        language === 'bg'
          ? 'Неуспешно активиране на известията.'
          : 'Failed to update push notification settings.'
      );
    } finally {
      setPushBusy(false);
    }
  };

  const handleEmailSubscribe = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!email.trim()) return;
    setEmailBusy(true);
    setFeedback(null);
    try {
      const res = await fetch('/api/live/notifications/subscribe', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          channel: 'email',
          email: email.trim(),
          sessionId: sessionId || null,
          userId: isAuthenticated && user?.id ? user.id : null,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        setFeedback(data.error || 'Failed to subscribe');
        return;
      }
      setEmailSaved(true);
      localStorage.setItem('modabox_live_subscribed', '1');
      setFeedback(
        language === 'bg'
          ? 'Записахме вашия имейл за напомняне за LIVE излъчванията.'
          : 'Email saved! We will remind you before our next LIVE show.'
      );
    } catch {
      setFeedback(language === 'bg' ? 'Мрежова грешка' : 'Network error');
    } finally {
      setEmailBusy(false);
    }
  };

  return (
    <div
      className="rounded-2xl border p-4 sm:p-5"
      style={{
        backgroundColor: theme.colors.surface,
        borderColor: theme.colors.border,
      }}
    >
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h3 className="text-sm font-semibold" style={{ color: theme.colors.text }}>
            {language === 'bg'
              ? 'Не пропускайте следващия Modabox LIVE'
              : 'Never miss the next Modabox LIVE'}
          </h3>
          <p className="mt-0.5 text-xs" style={{ color: theme.colors.textSecondary }}>
            {language === 'bg'
              ? 'Получете известие при старта на излъчването и ексклузивните LIVE оферти.'
              : 'Get notified right when we go live with new collections and exclusive drops.'}
          </p>
        </div>

        {pushSupported && (
          <button
            type="button"
            disabled={pushBusy}
            onClick={handleTogglePush}
            className="inline-flex shrink-0 items-center justify-center gap-2 rounded-xl border px-4 py-2 text-xs font-semibold transition"
            style={{
              backgroundColor: pushSubscribed ? theme.colors.secondary : theme.colors.primary,
              color: pushSubscribed ? theme.colors.text : '#ffffff',
              borderColor: pushSubscribed ? theme.colors.border : theme.colors.primary,
            }}
          >
            {pushBusy ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : pushSubscribed ? (
              <BellOff className="h-3.5 w-3.5" />
            ) : (
              <Bell className="h-3.5 w-3.5" />
            )}
            {pushSubscribed
              ? language === 'bg'
                ? 'Спри Push известия'
                : 'Unsubscribe Push'
              : language === 'bg'
                ? 'Активирай известия'
                : 'Enable Push Alerts'}
          </button>
        )}
      </div>

      {/* Email Reminder Form */}
      <form onSubmit={handleEmailSubscribe} className="mt-3.5 flex flex-col sm:flex-row gap-2">
        <div className="relative flex-1">
          <Mail className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 opacity-50" />
          <input
            type="email"
            required
            value={email}
            onChange={(e) => {
              setEmail(e.target.value);
              if (emailSaved) setEmailSaved(false);
            }}
            placeholder={
              language === 'bg'
                ? 'Вашият имейл за напомняне...'
                : 'Your email for LIVE reminders...'
            }
            className="w-full rounded-xl border py-2 pl-9 pr-3 text-xs sm:text-sm focus:outline-none"
            style={{
              backgroundColor: theme.colors.background,
              borderColor: theme.colors.border,
              color: theme.colors.text,
            }}
          />
        </div>
        <button
          type="submit"
          disabled={emailBusy || !email.trim()}
          className="inline-flex items-center justify-center gap-1.5 rounded-xl border px-4 py-2 text-xs font-semibold transition disabled:opacity-50"
          style={{
            backgroundColor: theme.colors.secondary,
            borderColor: theme.colors.border,
            color: theme.colors.text,
          }}
        >
          {emailBusy ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
          ) : emailSaved ? (
            <Check className="h-3.5 w-3.5 text-emerald-600" />
          ) : (
            <Bell className="h-3.5 w-3.5" />
          )}
          {emailSaved
            ? language === 'bg'
              ? 'Записан'
              : 'Subscribed'
            : language === 'bg'
              ? 'Напомни ми по имейл'
              : 'Remind by Email'}
        </button>
      </form>

      {feedback && (
        <p className="mt-2 text-xs" style={{ color: theme.colors.primary }}>
          {feedback}
        </p>
      )}
    </div>
  );
}
