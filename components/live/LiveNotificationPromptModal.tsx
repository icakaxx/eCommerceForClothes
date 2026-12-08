'use client';

import React, { useEffect, useState } from 'react';
import { Bell, X, Loader2, CheckCircle2, Mail, Share } from 'lucide-react';
import { useTheme } from '@/context/ThemeContext';
import { useAuth } from '@/context/AuthContext';

interface LiveNotificationPromptModalProps {
  sessionId?: string | null;
  vapidPublicKey?: string | null;
  language?: 'bg' | 'en';
}

const DISMISS_KEY = 'modabox_live_notif_prompt_dismissed_at';
const SUBSCRIBED_KEY = 'modabox_live_subscribed';
const DISMISS_COOLDOWN_MS = 24 * 60 * 60 * 1000; // 24 hours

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

function detectIosNonStandalone(): boolean {
  if (typeof window === 'undefined') return false;
  const ua = window.navigator.userAgent || '';
  const isIos = /iPad|iPhone|iPod/.test(ua);
  const isStandalone =
    window.matchMedia?.('(display-mode: standalone)')?.matches ||
    Boolean((window.navigator as any).standalone);
  return isIos && !isStandalone;
}

export default function LiveNotificationPromptModal({
  sessionId,
  vapidPublicKey,
  language = 'bg',
}: LiveNotificationPromptModalProps) {
  const { theme } = useTheme();
  const { user, isAuthenticated } = useAuth();

  const [isOpen, setIsOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [subscribed, setSubscribed] = useState(false);
  const [showEmailFallback, setShowEmailFallback] = useState(false);
  const [isIosSafariBrowser, setIsIosSafariBrowser] = useState(false);
  const [email, setEmail] = useState('');
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  useEffect(() => {
    if (isAuthenticated && user?.email && !email) {
      setEmail(user.email);
    }
  }, [isAuthenticated, user?.email, email]);

  // Check if visitor is already subscribed (PushManager or saved subscription flag)
  useEffect(() => {
    if (typeof window === 'undefined') return;

    let cancelled = false;
    let openTimer: ReturnType<typeof setTimeout> | null = null;

    const checkSubscriptionStatus = async () => {
      // 1. Respect explicit prior subscription
      if (localStorage.getItem(SUBSCRIBED_KEY) === '1') {
        return;
      }

      // 2. Respect recent dismissal cooldown (24h)
      const dismissedAt = Number(localStorage.getItem(DISMISS_KEY) || '0');
      if (dismissedAt && Date.now() - dismissedAt < DISMISS_COOLDOWN_MS) {
        return;
      }

      // 3. Respect browser-level "denied" permission (don't nag if user blocked notifications)
      if ('Notification' in window && Notification.permission === 'denied') {
        return;
      }

      // 4. Check active Service Worker PushManager subscription
      if ('serviceWorker' in navigator && 'PushManager' in window) {
        try {
          const reg = await navigator.serviceWorker.getRegistration('/sw.js');
          const existingSub = await reg?.pushManager?.getSubscription();
          if (existingSub) {
            localStorage.setItem(SUBSCRIBED_KEY, '1');
            return;
          }
        } catch {
          // Ignore SW lookup error and proceed to check
        }
      }

      if (cancelled) return;

      const iosBrowser = detectIosNonStandalone();
      setIsIosSafariBrowser(iosBrowser);

      // Show prompt smoothly after 2.2 seconds on /live
      openTimer = setTimeout(() => {
        if (!cancelled) {
          setIsOpen(true);
        }
      }, 2200);
    };

    void checkSubscriptionStatus();

    return () => {
      cancelled = true;
      if (openTimer) clearTimeout(openTimer);
    };
  }, []);

  const handleDismiss = () => {
    if (typeof window !== 'undefined') {
      localStorage.setItem(DISMISS_KEY, String(Date.now()));
    }
    setIsOpen(false);
  };

  const handleAllowNotifications = async () => {
    setBusy(true);
    setStatusMessage(null);

    try {
      const canNativePush =
        typeof window !== 'undefined' &&
        'serviceWorker' in navigator &&
        'PushManager' in window &&
        'Notification' in window &&
        Boolean(vapidPublicKey) &&
        !isIosSafariBrowser;

      if (!canNativePush) {
        setShowEmailFallback(true);
        setBusy(false);
        return;
      }

      // Request native phone/browser notification permission
      const permission = await Notification.requestPermission();
      if (permission !== 'granted') {
        setStatusMessage(
          language === 'bg'
            ? 'Известията не бяха разрешени в браузъра. Можете да се абонирате по имейл:'
            : 'Browser notifications were not allowed. You can subscribe via email instead:'
        );
        setShowEmailFallback(true);
        setBusy(false);
        return;
      }

      const registration =
        (await navigator.serviceWorker.getRegistration('/sw.js')) ||
        (await navigator.serviceWorker.register('/sw.js'));
      await navigator.serviceWorker.ready;

      const subscription = await registration.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: urlBase64ToUint8Array(vapidPublicKey!) as BufferSource,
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
        setStatusMessage(data.error || 'Could not save subscription');
        setShowEmailFallback(true);
        return;
      }

      localStorage.setItem(SUBSCRIBED_KEY, '1');
      setSubscribed(true);
      setTimeout(() => setIsOpen(false), 1800);
    } catch {
      setStatusMessage(
        language === 'bg'
          ? 'Неуспешно активиране на Push известия. Абонирайте се по имейл:'
          : 'Could not enable push notifications. Subscribe by email instead:'
      );
      setShowEmailFallback(true);
    } finally {
      setBusy(false);
    }
  };

  const handleEmailSubscribe = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!email.trim()) return;
    setBusy(true);
    setStatusMessage(null);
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
        setStatusMessage(data.error || 'Failed to subscribe');
        return;
      }
      localStorage.setItem(SUBSCRIBED_KEY, '1');
      setSubscribed(true);
      setTimeout(() => setIsOpen(false), 1800);
    } catch {
      setStatusMessage(language === 'bg' ? 'Мрежова грешка' : 'Network error');
    } finally {
      setBusy(false);
    }
  };

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center p-4 sm:items-center">
      <div
        className="absolute inset-0 bg-black/50 backdrop-blur-[2px]"
        onClick={handleDismiss}
      />

      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="live-notif-modal-title"
        className="relative z-10 w-full max-w-sm rounded-3xl border p-5 sm:p-6 shadow-2xl"
        style={{
          backgroundColor: theme.colors.surface,
          borderColor: theme.colors.border,
        }}
      >
        <button
          type="button"
          onClick={handleDismiss}
          aria-label="Close"
          className="absolute right-3.5 top-3.5 rounded-full p-1.5 transition hover:opacity-70"
          style={{ color: theme.colors.textSecondary }}
        >
          <X className="h-4 w-4" />
        </button>

        {subscribed ? (
          <div className="py-4 text-center space-y-2">
            <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-emerald-100 text-emerald-700">
              <CheckCircle2 className="h-7 w-7" />
            </div>
            <h3 className="font-serif text-xl" style={{ color: theme.colors.text }}>
              {language === 'bg' ? 'Абонаментът е активен!' : 'Notifications Enabled!'}
            </h3>
            <p className="text-xs" style={{ color: theme.colors.textSecondary }}>
              {language === 'bg'
                ? 'Ще ви известим веднага щом започнем следващия ModaBox LIVE.'
                : 'We will notify you right when our next ModaBox LIVE begins.'}
            </p>
          </div>
        ) : (
          <div className="space-y-4">
            <div
              className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl"
              style={{ backgroundColor: theme.colors.secondary }}
            >
              <Bell className="h-6 w-6" style={{ color: theme.colors.primary }} />
            </div>

            <div className="text-center space-y-1.5">
              <h3
                id="live-notif-modal-title"
                className="font-serif text-lg sm:text-xl leading-snug"
                style={{ color: theme.colors.text }}
              >
                {language === 'bg'
                  ? 'Разрешавате ли ModaBox да изпраща известия на телефона ви?'
                  : 'Allow ModaBox to send notifications to your phone?'}
              </h3>
              <p className="text-xs leading-relaxed" style={{ color: theme.colors.textSecondary }}>
                {language === 'bg'
                  ? 'Ще получавате мигновено известие, когато започнем LIVE излъчване или пуснем лимитирани модели. Можете да ги спрете по всяко време.'
                  : 'Get instant alerts when we go LIVE or drop limited-quantity items. You can unsubscribe anytime.'}
              </p>
            </div>

            {/* iOS Safari instruction if opened in browser tab instead of installed PWA */}
            {isIosSafariBrowser && showEmailFallback && (
              <div
                className="rounded-xl border p-3 text-[11px] leading-relaxed"
                style={{
                  backgroundColor: theme.colors.secondary,
                  borderColor: theme.colors.border,
                  color: theme.colors.text,
                }}
              >
                <p className="font-semibold flex items-center gap-1.5">
                  <Share className="h-3.5 w-3.5" />
                  {language === 'bg' ? 'За Push известия на iPhone:' : 'For iPhone Push Alerts:'}
                </p>
                <p className="mt-1" style={{ color: theme.colors.textSecondary }}>
                  {language === 'bg'
                    ? 'Натиснете Share → „Добави към начален екран“, или се абонирайте по имейл по-долу.'
                    : 'Tap Share → "Add to Home Screen", or subscribe by email below.'}
                </p>
              </div>
            )}

            {statusMessage && (
              <p className="text-center text-xs text-amber-700">{statusMessage}</p>
            )}

            {!showEmailFallback ? (
              <div className="space-y-2">
                <button
                  type="button"
                  disabled={busy}
                  onClick={handleAllowNotifications}
                  className="flex w-full items-center justify-center gap-2 rounded-xl px-4 py-3 text-sm font-semibold text-white transition hover:opacity-95 disabled:opacity-60"
                  style={{ backgroundColor: theme.colors.primary }}
                >
                  {busy ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <Bell className="h-4 w-4" />
                  )}
                  {language === 'bg' ? 'Да, разреши известия' : 'Allow Notifications'}
                </button>
                <button
                  type="button"
                  onClick={handleDismiss}
                  className="w-full rounded-xl py-2 text-xs font-medium transition hover:opacity-75"
                  style={{ color: theme.colors.textSecondary }}
                >
                  {language === 'bg' ? 'Не сега' : 'Not now'}
                </button>
              </div>
            ) : (
              <form onSubmit={handleEmailSubscribe} className="space-y-2.5">
                <div className="relative">
                  <Mail className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 opacity-50" />
                  <input
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder={
                      language === 'bg' ? 'Вашият имейл адрес...' : 'Your email address...'
                    }
                    className="w-full rounded-xl border py-2.5 pl-9 pr-3 text-sm focus:outline-none"
                    style={{
                      backgroundColor: theme.colors.background,
                      borderColor: theme.colors.border,
                      color: theme.colors.text,
                    }}
                  />
                </div>
                <button
                  type="submit"
                  disabled={busy || !email.trim()}
                  className="flex w-full items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-sm font-semibold text-white transition hover:opacity-95 disabled:opacity-60"
                  style={{ backgroundColor: theme.colors.primary }}
                >
                  {busy ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <Bell className="h-4 w-4" />
                  )}
                  {language === 'bg' ? 'Абонирай ме за LIVE' : 'Notify Me for LIVE'}
                </button>
                <button
                  type="button"
                  onClick={handleDismiss}
                  className="w-full rounded-xl py-1.5 text-xs font-medium"
                  style={{ color: theme.colors.textSecondary }}
                >
                  {language === 'bg' ? 'Не сега' : 'Not now'}
                </button>
              </form>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
