'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import {
  Users,
  ShoppingBag,
  Share2,
  Check,
  Calendar,
  ArrowLeft,
  Radio,
  MessageCircle,
  Sparkles,
} from 'lucide-react';
import { supabase } from '@/lib/supabase-browser';
import { useTheme } from '@/context/ThemeContext';
import { useLanguage } from '@/context/LanguageContext';
import { useCart } from '@/context/CartContext';
import { useStoreSettings } from '@/context/StoreSettingsContext';
import LiveVideoPlayer from '@/components/live/LiveVideoPlayer';
import LiveProductOverlay from '@/components/live/LiveProductOverlay';
import FeaturedProductCard from '@/components/live/FeaturedProductCard';
import LiveChat, {
  type FloatingReaction,
  type ReactionEmoji,
} from '@/components/live/LiveChat';
import LiveQuickCheckoutDrawer from '@/components/live/LiveQuickCheckoutDrawer';
import LiveNotifyWidget from '@/components/live/LiveNotifyWidget';
import LiveNotificationPromptModal from '@/components/live/LiveNotificationPromptModal';
import type {
  LiveChatMessage,
  LiveFeaturedProduct,
  LivePlaybackUrls,
  LiveSession,
} from '@/lib/live/types';

function getOrCreateViewerKey(): string {
  if (typeof window === 'undefined') return 'v_ssr';
  const existing = localStorage.getItem('modabox_live_viewer_key');
  if (existing && /^[a-zA-Z0-9_-]{6,80}$/.test(existing)) {
    return existing;
  }
  const randomPart =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID().replace(/-/g, '').slice(0, 16)
      : Math.random().toString(36).slice(2, 14);
  const key = `v_${randomPart}`;
  localStorage.setItem('modabox_live_viewer_key', key);
  return key;
}

export default function LiveShoppingExperience() {
  const { theme } = useTheme();
  const { language } = useLanguage();
  const { totalItems } = useCart();
  const { settings } = useStoreSettings();

  const lang: 'bg' | 'en' = language === 'en' ? 'en' : 'bg';

  const [loading, setLoading] = useState(true);
  const [session, setSession] = useState<LiveSession | null>(null);
  const [upcomingSessions, setUpcomingSessions] = useState<LiveSession[]>([]);
  const [playback, setPlayback] = useState<LivePlaybackUrls | null>(null);
  const [featuredProduct, setFeaturedProduct] = useState<LiveFeaturedProduct | null>(null);
  const [featuredHistory, setFeaturedHistory] = useState<LiveFeaturedProduct[]>([]);
  const [messages, setMessages] = useState<LiveChatMessage[]>([]);
  const [pinnedMessage, setPinnedMessage] = useState<LiveChatMessage | null>(null);
  const [vapidPublicKey, setVapidPublicKey] = useState<string | null>(null);

  const [viewerCount, setViewerCount] = useState(1);
  const [viewerKey, setViewerKey] = useState('v_guest');
  const [floatingReactions, setFloatingReactions] = useState<FloatingReaction[]>([]);
  const [quickCheckoutOpen, setQuickCheckoutOpen] = useState(false);
  const [copiedShare, setCopiedShare] = useState(false);
  const [mobileTab, setMobileTab] = useState<'shop' | 'chat'>('shop');

  const [utmParams, setUtmParams] = useState<{
    source: string | null;
    medium: string | null;
    campaign: string | null;
  }>({ source: null, medium: null, campaign: null });

  const channelRef = useRef<ReturnType<typeof supabase.channel> | null>(null);
  const joinedAtRef = useRef<number>(Date.now());
  const hasTrackedJoinRef = useRef<string | null>(null);
  const lastReportedPeakRef = useRef<number>(0);
  const reactionBroadcastCountRef = useRef<number>(0);

  // Capture viewer key and UTM parameters on mount
  useEffect(() => {
    setViewerKey(getOrCreateViewerKey());
    if (typeof window !== 'undefined') {
      const params = new URLSearchParams(window.location.search);
      const source = params.get('utm_source');
      const medium = params.get('utm_medium');
      const campaign = params.get('utm_campaign');
      if (source || medium || campaign) {
        const captured = { source, medium, campaign };
        setUtmParams(captured);
        sessionStorage.setItem('modabox_live_utm', JSON.stringify(captured));
      } else {
        try {
          const saved = sessionStorage.getItem('modabox_live_utm');
          if (saved) setUtmParams(JSON.parse(saved));
        } catch {}
      }
    }
  }, []);

  const loadCurrentState = useCallback(async () => {
    try {
      const res = await fetch('/api/live/current', { cache: 'no-store' });
      const data = await res.json();
      if (data.success) {
        setSession(data.session || null);
        setUpcomingSessions(data.upcomingSessions || []);
        setPlayback(data.playback || null);
        setFeaturedProduct(data.featuredProduct || null);
        setFeaturedHistory(data.featuredHistory || []);
        setMessages(data.messages || []);
        setPinnedMessage(data.pinnedMessage || null);
        setVapidPublicKey(data.vapidPublicKey || null);
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadCurrentState();
  }, [loadCurrentState]);

  const refreshFeaturedProduct = useCallback(async (sessionId: string) => {
    try {
      const res = await fetch(
        `/api/live/featured?sessionId=${encodeURIComponent(sessionId)}`,
        { cache: 'no-store' }
      );
      const data = await res.json();
      if (data.success) {
        setFeaturedProduct(data.featuredProduct || null);
        setFeaturedHistory(data.featuredHistory || []);
      }
    } catch {
      // non-fatal
    }
  }, []);

  const trackEvent = useCallback(
    async (
      eventType: 'join' | 'leave' | 'product_click' | 'add_to_cart' | 'checkout_start',
      extras?: { productId?: string; durationSeconds?: number; concurrentViewers?: number }
    ) => {
      if (!session?.id) return;
      try {
        await fetch('/api/live/events', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          keepalive: eventType === 'leave',
          body: JSON.stringify({
            sessionId: session.id,
            viewerId: viewerKey,
            eventType,
            productId: extras?.productId ?? null,
            durationSeconds: extras?.durationSeconds ?? null,
            concurrentViewers: extras?.concurrentViewers ?? null,
            utmSource: utmParams.source,
            utmMedium: utmParams.medium,
            utmCampaign: utmParams.campaign,
          }),
        });
      } catch {
        // non-blocking analytics
      }
    },
    [session?.id, viewerKey, utmParams]
  );

  // Track join once per session & leave duration on unload
  useEffect(() => {
    if (!session?.id || viewerKey === 'v_guest') return;
    if (hasTrackedJoinRef.current !== session.id) {
      hasTrackedJoinRef.current = session.id;
      joinedAtRef.current = Date.now();
      void trackEvent('join', { concurrentViewers: viewerCount });
    }

    const handleUnload = () => {
      const durationSec = Math.max(
        1,
        Math.round((Date.now() - joinedAtRef.current) / 1000)
      );
      void trackEvent('leave', { durationSeconds: durationSec });
    };

    window.addEventListener('beforeunload', handleUnload);
    return () => {
      window.removeEventListener('beforeunload', handleUnload);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session?.id, viewerKey]);

  const spawnReaction = useCallback((emoji: ReactionEmoji) => {
    const id = `${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    const xOffset = Math.floor(Math.random() * 44);
    setFloatingReactions((prev) => [...prev.slice(-12), { id, emoji, xOffset }]);
    setTimeout(() => {
      setFloatingReactions((prev) => prev.filter((item) => item.id !== id));
    }, 1800);
  }, []);

  // Subscribe to Supabase Realtime: Postgres Changes + Presence + Broadcast
  useEffect(() => {
    if (!session?.id) return;

    const sessionId = session.id;
    const channel = supabase.channel(`modabox-live:${sessionId}`, {
      config: {
        presence: { key: viewerKey },
        broadcast: { self: false },
      },
    });
    channelRef.current = channel;

    // 1. Live session lifecycle & chat toggle updates
    channel.on(
      'postgres_changes',
      {
        event: 'UPDATE',
        schema: 'public',
        table: 'live_sessions',
        filter: `id=eq.${sessionId}`,
      },
      (payload) => {
        const updated = payload.new as LiveSession;
        setSession((prev) => (prev ? { ...prev, ...updated } : updated));
        if (updated.status === 'live' || updated.playback_configuration) {
          void loadCurrentState();
        }
      }
    );

    // 2. Featured product changes -> re-fetch fresh live stock from server
    channel.on(
      'postgres_changes',
      {
        event: '*',
        schema: 'public',
        table: 'live_featured_products',
        filter: `session_id=eq.${sessionId}`,
      },
      () => {
        void refreshFeaturedProduct(sessionId);
      }
    );

    // 3. New chat messages
    channel.on(
      'postgres_changes',
      {
        event: 'INSERT',
        schema: 'public',
        table: 'live_chat_messages',
        filter: `session_id=eq.${sessionId}`,
      },
      (payload) => {
        const incoming = payload.new as LiveChatMessage;
        if (incoming.is_moderated) return;
        setMessages((prev) => {
          if (prev.some((m) => m.id === incoming.id)) return prev;
          return [...prev.slice(-149), incoming];
        });
      }
    );

    // 4. Chat moderation (delete / pin / unpin)
    channel.on(
      'postgres_changes',
      {
        event: 'UPDATE',
        schema: 'public',
        table: 'live_chat_messages',
        filter: `session_id=eq.${sessionId}`,
      },
      (payload) => {
        const updated = payload.new as LiveChatMessage;
        setMessages((prev) =>
          updated.is_moderated
            ? prev.filter((m) => m.id !== updated.id)
            : prev.map((m) => (m.id === updated.id ? updated : m))
        );

        if (updated.is_pinned && !updated.is_moderated) {
          setPinnedMessage(updated);
        } else {
          setPinnedMessage((curr) =>
            curr && curr.id === updated.id ? null : curr
          );
        }
      }
    );

    // 5. Ephemeral reactions broadcast (zero DB writes)
    channel.on('broadcast', { event: 'reaction' }, ({ payload }) => {
      if (payload?.emoji) {
        spawnReaction(payload.emoji as ReactionEmoji);
      }
    });

    // 6. Real-time concurrent viewer count via Presence
    channel.on('presence', { event: 'sync' }, () => {
      const state = channel.presenceState();
      const count = Math.max(1, Object.keys(state).length);
      setViewerCount(count);

      // Periodically report a new peak viewer count (only when it meaningfully rises)
      if (count > lastReportedPeakRef.current && count > (session.peak_viewers || 0)) {
        lastReportedPeakRef.current = count;
        void trackEvent('join', { concurrentViewers: count });
      }
    });

    channel.subscribe(async (status) => {
      if (status === 'SUBSCRIBED') {
        await channel.track({
          joinedAt: new Date().toISOString(),
        });
      }
    });

    return () => {
      supabase.removeChannel(channel);
      channelRef.current = null;
    };
  }, [
    session?.id,
    session?.peak_viewers,
    viewerKey,
    loadCurrentState,
    refreshFeaturedProduct,
    spawnReaction,
    trackEvent,
  ]);

  // Also watch globally for any newly started LIVE session if user landed while offline
  useEffect(() => {
    if (session?.status === 'live') return;
    const globalChannel = supabase
      .channel('modabox-live-global-status')
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'live_sessions' },
        () => {
          void loadCurrentState();
        }
      )
      .subscribe();

    return () => {
      supabase.removeChannel(globalChannel);
    };
  }, [session?.status, loadCurrentState]);

  const handleSendReaction = (emoji: ReactionEmoji) => {
    // Always animate locally so the user sees immediate UI feedback
    spawnReaction(emoji);

    // Silently cap outbound server broadcasts at 3 per session (anti-spam, zero extra network calls)
    const storageKey = `modabox_live_react_sent_${session?.id || 'default'}`;
    let sentCount = reactionBroadcastCountRef.current;
    if (typeof window !== 'undefined') {
      const persisted = Number(sessionStorage.getItem(storageKey) || '0');
      if (Number.isFinite(persisted) && persisted > sentCount) {
        sentCount = persisted;
      }
    }

    if (sentCount >= 3) {
      return;
    }

    const nextCount = sentCount + 1;
    reactionBroadcastCountRef.current = nextCount;
    if (typeof window !== 'undefined') {
      sessionStorage.setItem(storageKey, String(nextCount));
    }

    channelRef.current?.send({
      type: 'broadcast',
      event: 'reaction',
      payload: { emoji },
    });
  };

  const handleShare = async () => {
    const shareUrl = `${window.location.origin}/live`;
    try {
      if (navigator.share) {
        await navigator.share({
          title: session?.title || 'ModaBox LIVE',
          url: shareUrl,
        });
        return;
      }
      await navigator.clipboard.writeText(shareUrl);
      setCopiedShare(true);
      setTimeout(() => setCopiedShare(false), 2000);
    } catch {}
  };

  const storeName = settings?.storename || 'MODABOX';
  const isLive = session?.status === 'live';

  return (
    <div
      className="min-h-screen pb-8 lg:pb-12"
      style={{ backgroundColor: theme.colors.background }}
    >
      {/* Mobile Translucent Overlay Top Header (so /live opens true edge-to-edge fullscreen on phones) */}
      <header className="fixed inset-x-0 top-0 z-30 flex h-12 items-center justify-between px-3 pt-[env(safe-area-inset-top)] text-white lg:hidden">
        <div className="flex items-center gap-2 min-w-0">
          <Link
            href="/"
            aria-label="Back to store"
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-black/45 text-white backdrop-blur-md"
          >
            <ArrowLeft className="h-4 w-4" />
          </Link>
          <div className="flex items-center gap-1.5 rounded-full bg-black/45 px-2.5 py-1 backdrop-blur-md min-w-0">
            <span className="font-serif text-sm tracking-wide text-white shrink-0">
              {storeName}
            </span>
            <span
              className={`inline-flex shrink-0 items-center gap-1 rounded-full px-1.5 py-0.5 text-[9px] font-bold tracking-wider ${
                isLive ? 'bg-red-600 text-white' : 'bg-white/20 text-white'
              }`}
            >
              LIVE
            </span>
            {session?.title && (
              <span className="truncate text-[11px] text-white/80 max-w-[110px]">
                {session.title}
              </span>
            )}
          </div>
        </div>

        <button
          type="button"
          onClick={handleShare}
          aria-label="Share LIVE"
          className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-black/45 text-white backdrop-blur-md"
        >
          {copiedShare ? (
            <Check className="h-4 w-4 text-emerald-400" />
          ) : (
            <Share2 className="h-4 w-4" />
          )}
        </button>
      </header>

      {/* Desktop Minimal Focused Live Header */}
      <header
        className="hidden lg:block sticky top-0 z-40 border-b backdrop-blur-md"
        style={{
          backgroundColor: `${theme.colors.surface}ee`,
          borderColor: theme.colors.border,
        }}
      >
        <div className="mx-auto flex h-14 max-w-7xl items-center justify-between px-3 sm:px-6">
          <div className="flex items-center gap-3 min-w-0">
            <Link
              href="/"
              className="inline-flex items-center gap-1.5 text-xs font-medium transition hover:opacity-75"
              style={{ color: theme.colors.textSecondary }}
            >
              <ArrowLeft className="h-4 w-4" />
              <span className="hidden sm:inline">
                {lang === 'bg' ? 'Магазин' : 'Store'}
              </span>
            </Link>
            <div className="h-4 w-px" style={{ backgroundColor: theme.colors.border }} />
            <Link href="/live" className="flex items-center gap-2 truncate">
              <span
                className="font-serif text-lg sm:text-xl tracking-wide"
                style={{ color: theme.colors.text }}
              >
                {storeName}
              </span>
              <span
                className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-bold tracking-wider ${
                  isLive
                    ? 'bg-red-600 text-white'
                    : 'bg-neutral-200 text-neutral-700'
                }`}
              >
                <Radio className="h-2.5 w-2.5" />
                LIVE
              </span>
            </Link>
          </div>

          <div className="flex items-center gap-2 sm:gap-3">
            {/* Live Viewer Count */}
            <div
              className="inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-semibold"
              style={{
                backgroundColor: theme.colors.secondary,
                borderColor: theme.colors.border,
                color: theme.colors.text,
              }}
            >
              <Users className="h-3.5 w-3.5" style={{ color: theme.colors.primary }} />
              <span>{viewerCount}</span>
              <span className="hidden sm:inline font-normal" style={{ color: theme.colors.textSecondary }}>
                {lang === 'bg' ? 'зрители' : 'watching'}
              </span>
            </div>

            {/* Share */}
            <button
              type="button"
              onClick={handleShare}
              aria-label="Share LIVE"
              className="flex h-9 w-9 items-center justify-center rounded-full border transition hover:opacity-80"
              style={{
                borderColor: theme.colors.border,
                color: theme.colors.text,
              }}
            >
              {copiedShare ? (
                <Check className="h-4 w-4 text-emerald-600" />
              ) : (
                <Share2 className="h-4 w-4" />
              )}
            </button>

            {/* Quick Checkout Cart Trigger */}
            <button
              type="button"
              onClick={() => setQuickCheckoutOpen(true)}
              className="relative inline-flex items-center gap-1.5 rounded-full px-3.5 py-2 text-xs font-semibold text-white transition hover:opacity-90"
              style={{ backgroundColor: theme.colors.primary }}
            >
              <ShoppingBag className="h-4 w-4" />
              <span className="hidden sm:inline">
                {lang === 'bg' ? 'Количка' : 'Cart'}
              </span>
              {totalItems > 0 && (
                <span className="flex h-5 min-w-[20px] items-center justify-center rounded-full bg-white px-1 text-[11px] font-bold text-neutral-900">
                  {totalItems}
                </span>
              )}
            </button>
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="mx-auto max-w-7xl px-0 pt-0 lg:px-6 lg:pt-6">
        {loading ? (
          <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
            <div className="lg:col-span-8 h-[100dvh] lg:h-auto lg:aspect-video animate-pulse lg:rounded-2xl bg-neutral-900 lg:bg-neutral-200" />
            <div className="hidden lg:block lg:col-span-4 h-[420px] animate-pulse rounded-2xl bg-neutral-200" />
          </div>
        ) : (
          <>
            {/* Session Title Banner (Desktop only — mobile shows title cleanly in top overlay bar) */}
            {session && (
              <div className="hidden lg:flex mb-3 flex-wrap items-baseline justify-between gap-2">
                <div>
                  <h1
                    className="font-serif text-xl sm:text-2xl"
                    style={{ color: theme.colors.text }}
                  >
                    {session.title}
                  </h1>
                  {session.description && (
                    <p
                      className="mt-0.5 text-xs sm:text-sm"
                      style={{ color: theme.colors.textSecondary }}
                    >
                      {session.description}
                    </p>
                  )}
                </div>
              </div>
            )}

            {/* Desktop Grid: Left Video (with eBay-style Product Overlay + Swipe-to-Buy), Right Live Chat */}
            <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
              <div className="space-y-4 lg:col-span-8">
                {/* Video Player: 100dvh edge-to-edge full screen by default on mobile */}
                <LiveVideoPlayer
                  playback={playback}
                  sessionStatus={session?.status || null}
                  sessionTitle={session?.title}
                  scheduledAt={session?.scheduled_at}
                  language={lang}
                  mobileFullScreen
                  overlay={
                    <LiveProductOverlay
                      product={featuredProduct}
                      history={featuredHistory}
                      viewerCount={viewerCount}
                      sessionId={session?.id || null}
                      viewerKey={viewerKey}
                      messages={messages}
                      chatEnabled={session?.chat_enabled ?? true}
                      language={lang}
                      onSelectProduct={(item) => setFeaturedProduct(item)}
                      onTrackEvent={(type, productId) =>
                        void trackEvent(type, { productId })
                      }
                      onOpenCheckout={() => setQuickCheckoutOpen(true)}
                      onSendReaction={handleSendReaction}
                      onOptimisticMessage={(msg) =>
                        setMessages((prev) =>
                          prev.some((m) => m.id === msg.id) ? prev : [...prev, msg]
                        )
                      }
                    />
                  }
                />

                {/* Mobile Switcher for Full Details / Full Chat (below the 100dvh fullscreen live stage) */}
                <div className="px-3 lg:px-0 space-y-4">
                  <div
                    className="grid grid-cols-2 gap-1 rounded-xl border p-1 lg:hidden"
                    style={{
                      backgroundColor: theme.colors.surface,
                      borderColor: theme.colors.border,
                    }}
                  >
                    <button
                      type="button"
                      onClick={() => setMobileTab('shop')}
                      className="flex items-center justify-center gap-1.5 rounded-lg py-2 text-xs font-semibold transition"
                      style={{
                        backgroundColor:
                          mobileTab === 'shop' ? theme.colors.primary : 'transparent',
                        color: mobileTab === 'shop' ? '#ffffff' : theme.colors.text,
                      }}
                    >
                      <Sparkles className="h-3.5 w-3.5" />
                      {lang === 'bg' ? 'Детайли за продукта' : 'Product Details'}
                    </button>
                    <button
                      type="button"
                      onClick={() => setMobileTab('chat')}
                      className="flex items-center justify-center gap-1.5 rounded-lg py-2 text-xs font-semibold transition"
                      style={{
                        backgroundColor:
                          mobileTab === 'chat' ? theme.colors.primary : 'transparent',
                        color: mobileTab === 'chat' ? '#ffffff' : theme.colors.text,
                      }}
                    >
                      <MessageCircle className="h-3.5 w-3.5" />
                      {lang === 'bg' ? 'Пълен чат' : 'Full Chat'} ({messages.length})
                    </button>
                  </div>

                  {/* Detailed Featured Product Card & Shown History below video */}
                  <div className={mobileTab === 'shop' ? 'block' : 'hidden lg:block'}>
                    <FeaturedProductCard
                      product={featuredProduct}
                      history={featuredHistory}
                      language={lang}
                      onSelectHistoryProduct={(item) => setFeaturedProduct(item)}
                      onTrackEvent={(type, productId) =>
                        void trackEvent(type, { productId })
                      }
                      onOpenQuickCheckout={() => setQuickCheckoutOpen(true)}
                    />
                  </div>
                </div>
              </div>

              {/* Right Column: Live Chat */}
              <div
                className={`px-3 lg:px-0 lg:col-span-4 ${
                  mobileTab === 'chat' ? 'block' : 'hidden lg:block'
                }`}
              >
                <LiveChat
                  sessionId={session?.id || null}
                  viewerKey={viewerKey}
                  messages={messages}
                  pinnedMessage={pinnedMessage}
                  chatEnabled={session?.chat_enabled ?? true}
                  language={lang}
                  floatingReactions={floatingReactions}
                  onSendReaction={handleSendReaction}
                  onOptimisticMessage={(msg) =>
                    setMessages((prev) =>
                      prev.some((m) => m.id === msg.id) ? prev : [...prev, msg]
                    )
                  }
                />
              </div>
            </div>

            {/* Upcoming Scheduled Broadcasts + Opt-In Notifications */}
            <section className="mt-8 px-3 lg:px-0 grid grid-cols-1 gap-5 lg:grid-cols-12">
              <div className="lg:col-span-7">
                <LiveNotifyWidget
                  sessionId={session?.id || null}
                  vapidPublicKey={vapidPublicKey}
                  language={lang}
                />
              </div>

              <div
                className="rounded-2xl border p-4 sm:p-5 lg:col-span-5"
                style={{
                  backgroundColor: theme.colors.surface,
                  borderColor: theme.colors.border,
                }}
              >
                <div className="flex items-center gap-2">
                  <Calendar className="h-4 w-4" style={{ color: theme.colors.primary }} />
                  <h3 className="text-sm font-semibold" style={{ color: theme.colors.text }}>
                    {lang === 'bg' ? 'Предстоящи излъчвания' : 'Upcoming Broadcasts'}
                  </h3>
                </div>
                {upcomingSessions.length === 0 ? (
                  <p className="mt-2 text-xs" style={{ color: theme.colors.textSecondary }}>
                    {lang === 'bg'
                      ? 'Следващите дати ще бъдат обявени скоро.'
                      : 'Next live shopping dates will be announced soon.'}
                  </p>
                ) : (
                  <ul className="mt-3 space-y-2.5">
                    {upcomingSessions.map((up) => (
                      <li
                        key={up.id}
                        className="rounded-xl border p-3"
                        style={{
                          backgroundColor: theme.colors.background,
                          borderColor: theme.colors.border,
                        }}
                      >
                        <p className="text-xs font-semibold" style={{ color: theme.colors.text }}>
                          {up.title}
                        </p>
                        {up.scheduled_at && (
                          <p
                            className="mt-0.5 text-[11px]"
                            style={{ color: theme.colors.primary }}
                          >
                            {new Date(up.scheduled_at).toLocaleString(
                              lang === 'bg' ? 'bg-BG' : 'en-GB',
                              { dateStyle: 'medium', timeStyle: 'short' }
                            )}
                          </p>
                        )}
                        {up.description && (
                          <p
                            className="mt-1 line-clamp-2 text-[11px]"
                            style={{ color: theme.colors.textSecondary }}
                          >
                            {up.description}
                          </p>
                        )}
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </section>
          </>
        )}
      </main>

      {/* In-Page Quick Checkout Drawer (Stream stays live in background) */}
      <LiveQuickCheckoutDrawer
        isOpen={quickCheckoutOpen}
        onClose={() => setQuickCheckoutOpen(false)}
        sessionId={session?.id || null}
        viewerId={viewerKey}
        utmParams={utmParams}
        language={lang}
        onCheckoutStarted={() => void trackEvent('checkout_start')}
      />

      {/* Opt-In Phone/Browser Notification Prompt (shown only if not subscribed) */}
      <LiveNotificationPromptModal
        sessionId={session?.id || null}
        vapidPublicKey={vapidPublicKey}
        language={lang}
      />
    </div>
  );
}
