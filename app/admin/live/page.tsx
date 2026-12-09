'use client';

import React, { useCallback, useEffect, useState } from 'react';
import Image from 'next/image';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  Radio,
  Play,
  Square,
  Copy,
  Check,
  RefreshCw,
  Eye,
  EyeOff,
  Search,
  Pin,
  Trash2,
  Ban,
  MessageSquareOff,
  MessageSquare,
  Send,
  Calendar,
  Bell,
  BarChart3,
  ExternalLink,
  Users,
  ShoppingBag,
  Sparkles,
  Loader2,
  ShieldAlert,
  Smartphone,
  Film,
  Download,
} from 'lucide-react';
import AdminLayout from '../components/AdminLayout';
import { getAdminSession } from '@/lib/auth';
import { adminAuthHeaders } from '@/lib/admin-auth-headers';
import { supabase } from '@/lib/supabase-browser';
import { useLanguage } from '@/context/LanguageContext';
import { useTheme } from '@/context/ThemeContext';
import LiveVideoPlayer, {
  type PlayerConnectionState,
} from '@/components/live/LiveVideoPlayer';
import MobileCameraBroadcaster from '@/components/live/MobileCameraBroadcaster';
import { analyzeLiveChatProfanity } from '@/lib/live/profanity-filter';
import type {
  LiveAnalyticsSummary,
  LiveChatMessage,
  LiveFeaturedProduct,
  LivePlaybackUrls,
  LiveSession,
  LiveStreamIngestConfig,
} from '@/lib/live/types';

type StudioTab =
  | 'studio'
  | 'camera'
  | 'products'
  | 'chat'
  | 'schedule'
  | 'analytics'
  | 'recordings';

interface RecordingItem {
  filename: string;
  streamPath: string;
  sizeBytes: number;
  recordedAt: string;
  streamUrl: string;
  downloadUrl: string;
  source: 'remote' | 'local';
}

function formatFileSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes >= 1024 * 1024 * 1024) {
    return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
  }
  if (bytes >= 1024 * 1024) {
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  }
  return `${Math.round(bytes / 1024)} KB`;
}

interface CatalogSearchItem {
  productId: string;
  name: string;
  sku: string | null;
  imageUrl: string;
  price: number;
  totalStock: number;
  sizes: Array<{ size: string; qty: number }>;
}

interface ChatRestriction {
  id: string;
  viewer_key: string;
  display_name: string | null;
  reason: string | null;
  expires_at: string | null;
  created_at: string;
}

const DEMO_TEST_HLS_URL = 'https://test-streams.mux.dev/x36xhzz/x36xhzz.m3u8';

export default function AdminLiveStudioPage() {
  const router = useRouter();
  const { language } = useLanguage();
  const { theme } = useTheme();
  const lang: 'bg' | 'en' = language === 'en' ? 'en' : 'bg';

  const [authChecked, setAuthChecked] = useState(false);
  const [activeTab, setActiveTab] = useState<StudioTab>('studio');
  const [busy, setBusy] = useState(false);
  const [toast, setToast] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  // Core studio data
  const [sessions, setSessions] = useState<LiveSession[]>([]);
  const [selectedSessionId, setSelectedSessionId] = useState<string | null>(null);
  const [ingest, setIngest] = useState<LiveStreamIngestConfig | null>(null);
  const [playback, setPlayback] = useState<LivePlaybackUrls | null>(null);
  const [subscribers, setSubscribers] = useState({ push: 0, email: 0, total: 0 });
  const [liveViewerCount, setLiveViewerCount] = useState(0);
  const [playerHealth, setPlayerHealth] = useState<PlayerConnectionState>('idle');

  // Stream & OBS controls
  const [showKey, setShowKey] = useState(false);
  const [copiedField, setCopiedField] = useState<string | null>(null);
  const [customHlsInput, setCustomHlsInput] = useState('');
  const [orientationInput, setOrientationInput] = useState<'landscape' | 'portrait'>('landscape');

  // Featured product switcher
  const [productQuery, setProductQuery] = useState('');
  const [catalog, setCatalog] = useState<CatalogSearchItem[]>([]);
  const [activeFeatured, setActiveFeatured] = useState<LiveFeaturedProduct | null>(null);
  const [hostNote, setHostNote] = useState('');

  // Chat moderation
  const [messages, setMessages] = useState<LiveChatMessage[]>([]);
  const [restrictions, setRestrictions] = useState<ChatRestriction[]>([]);
  const [hostMessageText, setHostMessageText] = useState('');
  const [showFlaggedOnly, setShowFlaggedOnly] = useState(false);
  const [dismissedFlagIds, setDismissedFlagIds] = useState<Record<string, boolean>>({});

  // Schedule & notifications
  const [newTitle, setNewTitle] = useState('');
  const [newDesc, setNewDesc] = useState('');
  const [newScheduledAt, setNewScheduledAt] = useState('');
  const [notifType, setNotifType] = useState<'live_started' | 'upcoming'>('live_started');
  const [notifTitle, setNotifTitle] = useState('ModaBox LIVE започна!');
  const [notifBody, setNotifBody] = useState(
    'Влезте на живо сега — представяме нови модели и ексклузивни LIVE оферти.'
  );

  // Analytics
  const [analytics, setAnalytics] = useState<LiveAnalyticsSummary | null>(null);

  // Recordings (last 3 saved MP4 broadcasts from VPS)
  const [recordings, setRecordings] = useState<RecordingItem[]>([]);
  const [recordingsLoading, setRecordingsLoading] = useState(false);
  const [recordingsWarning, setRecordingsWarning] = useState<string | null>(null);
  const [selectedRecording, setSelectedRecording] = useState<RecordingItem | null>(null);

  const selectedSession =
    sessions.find((s) => s.id === selectedSessionId) || sessions[0] || null;

  const notify = (type: 'ok' | 'err', text: string) => {
    setToast({ type, text });
    setTimeout(() => setToast(null), 4000);
  };

  // Auth check
  useEffect(() => {
    const check = async () => {
      const session = await getAdminSession();
      if (!session) {
        router.push('/admin/login');
        return;
      }
      setAuthChecked(true);
    };
    void check();
  }, [router]);

  const loadSessionsAndIngest = useCallback(async () => {
    const headers = await adminAuthHeaders();
    const res = await fetch('/api/admin/live/sessions', {
      headers,
      cache: 'no-store',
    });
    const data = await res.json();
    if (data.success) {
      const list: LiveSession[] = data.sessions || [];
      setSessions(list);
      setIngest(data.ingest || null);
      setPlayback(data.playback || null);
      setSubscribers(data.subscribers || { push: 0, email: 0, total: 0 });

      setSelectedSessionId((prev) => {
        if (prev && list.some((s) => s.id === prev)) return prev;
        return data.activeSession?.id || list[0]?.id || null;
      });
    }
  }, []);

  const loadCatalog = useCallback(
    async (queryStr: string, sessionId: string | null) => {
      const headers = await adminAuthHeaders();
      const params = new URLSearchParams();
      if (queryStr.trim()) params.set('q', queryStr.trim());
      if (sessionId) params.set('sessionId', sessionId);
      const res = await fetch(`/api/admin/live/featured?${params.toString()}`, {
        headers,
        cache: 'no-store',
      });
      const data = await res.json();
      if (data.success) {
        setCatalog(data.catalog || []);
        setActiveFeatured(data.activeFeatured || null);
      }
    },
    []
  );

  const loadChatAndRestrictions = useCallback(async (sessionId: string) => {
    const headers = await adminAuthHeaders();
    const [chatRes, restRes] = await Promise.all([
      fetch(`/api/live/chat?sessionId=${encodeURIComponent(sessionId)}`, {
        cache: 'no-store',
      }),
      fetch(`/api/admin/live/chat/moderate?sessionId=${encodeURIComponent(sessionId)}`, {
        headers,
        cache: 'no-store',
      }),
    ]);
    const chatData = await chatRes.json();
    const restData = await restRes.json();
    if (chatData.success) setMessages(chatData.messages || []);
    if (restData.success) setRestrictions(restData.restrictions || []);
  }, []);

  const loadAnalytics = useCallback(async (sessionId: string | null) => {
    const headers = await adminAuthHeaders();
    const url = sessionId
      ? `/api/admin/live/analytics?sessionId=${encodeURIComponent(sessionId)}`
      : '/api/admin/live/analytics';
    const res = await fetch(url, { headers, cache: 'no-store' });
    const data = await res.json();
    if (data.success) setAnalytics(data.analytics);
  }, []);

  const loadRecordings = useCallback(async (streamPath: string) => {
    setRecordingsLoading(true);
    setRecordingsWarning(null);
    try {
      const headers = await adminAuthHeaders();
      const res = await fetch(
        `/api/admin/live/recordings?streamPath=${encodeURIComponent(streamPath)}`,
        { headers, cache: 'no-store' }
      );
      const data = await res.json();
      if (data.success) {
        const list: RecordingItem[] = data.recordings || [];
        setRecordings(list);
        setRecordingsWarning(data.warning || null);
        setSelectedRecording((prev) => {
          if (prev && list.some((r) => r.filename === prev.filename)) {
            return list.find((r) => r.filename === prev.filename) || list[0] || null;
          }
          return list[0] || null;
        });
      }
    } finally {
      setRecordingsLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!authChecked || activeTab !== 'recordings') return;
    void loadRecordings(selectedSession?.stream_path || 'modabox-live');
  }, [authChecked, activeTab, selectedSession?.stream_path, loadRecordings]);

  useEffect(() => {
    if (!authChecked) return;
    void loadSessionsAndIngest();
  }, [authChecked, loadSessionsAndIngest]);

  useEffect(() => {
    if (!authChecked) return;
    void loadCatalog(productQuery, selectedSession?.id || null);
  }, [authChecked, productQuery, selectedSession?.id, loadCatalog]);

  useEffect(() => {
    if (!selectedSession) return;
    setCustomHlsInput(selectedSession.playback_configuration?.customHlsUrl || '');
    setOrientationInput(
      selectedSession.playback_configuration?.orientation === 'portrait'
        ? 'portrait'
        : 'landscape'
    );
    void loadChatAndRestrictions(selectedSession.id);
    void loadAnalytics(selectedSession.id);
  }, [selectedSession?.id, loadChatAndRestrictions, loadAnalytics]);

  // Realtime chat + Presence viewer monitor for selected session
  useEffect(() => {
    if (!authChecked || !selectedSession?.id) return;
    const sessionId = selectedSession.id;

    const channel = supabase.channel(`modabox-live:${sessionId}`, {
      config: { presence: { key: 'admin-studio' } },
    });

    channel.on(
      'postgres_changes',
      {
        event: 'INSERT',
        schema: 'public',
        table: 'live_chat_messages',
        filter: `session_id=eq.${sessionId}`,
      },
      (payload) => {
        const msg = payload.new as LiveChatMessage;
        if (msg.is_moderated) return;
        setMessages((prev) =>
          prev.some((m) => m.id === msg.id) ? prev : [...prev.slice(-149), msg]
        );
      }
    );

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
      }
    );

    channel.on('presence', { event: 'sync' }, () => {
      const state = channel.presenceState();
      // Exclude admin-studio key from customer viewer count
      const viewerKeys = Object.keys(state).filter((k) => k !== 'admin-studio');
      setLiveViewerCount(viewerKeys.length);
    });

    channel.subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [authChecked, selectedSession?.id]);

  const copyText = async (label: string, value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedField(label);
      setTimeout(() => setCopiedField(null), 2000);
    } catch {}
  };

  const handleSessionAction = async (
    action: 'start' | 'stop' | 'toggle_chat' | 'update',
    extra?: Record<string, unknown>
  ) => {
    if (!selectedSession) return;
    setBusy(true);
    try {
      const headers = {
        'Content-Type': 'application/json',
        ...(await adminAuthHeaders()),
      };
      const res = await fetch('/api/admin/live/sessions', {
        method: 'PATCH',
        headers,
        body: JSON.stringify({
          sessionId: selectedSession.id,
          action,
          ...extra,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        notify('err', data.error || 'Operation failed');
        return;
      }
      await loadSessionsAndIngest();
      notify(
        'ok',
        action === 'start'
          ? lang === 'bg'
            ? 'LIVE излъчването е стартирано!'
            : 'LIVE session started!'
          : action === 'stop'
            ? lang === 'bg'
              ? 'LIVE излъчването е спряно.'
              : 'LIVE session ended.'
            : lang === 'bg'
              ? 'Промените са запазени.'
              : 'Settings saved.'
      );
    } finally {
      setBusy(false);
    }
  };

  const handleCreateSession = async (startImmediately: boolean) => {
    const title = newTitle.trim() || (lang === 'bg' ? 'ModaBox LIVE Колекция' : 'ModaBox LIVE Drop');
    setBusy(true);
    try {
      const headers = {
        'Content-Type': 'application/json',
        ...(await adminAuthHeaders()),
      };
      const res = await fetch('/api/admin/live/sessions', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          title,
          description: newDesc.trim() || null,
          scheduledAt: newScheduledAt ? new Date(newScheduledAt).toISOString() : null,
          startImmediately,
          customHlsUrl: customHlsInput.trim() || null,
          orientation: orientationInput,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        notify('err', data.error || 'Failed to create session');
        return;
      }
      setNewTitle('');
      setNewDesc('');
      setNewScheduledAt('');
      setSelectedSessionId(data.session.id);
      await loadSessionsAndIngest();
      notify(
        'ok',
        startImmediately
          ? lang === 'bg'
            ? 'Нов LIVE стартиран!'
            : 'New LIVE session started!'
          : lang === 'bg'
            ? 'Излъчването е планирано!'
            : 'Broadcast scheduled!'
      );
    } finally {
      setBusy(false);
    }
  };

  const handleRotateKey = async () => {
    if (
      !window.confirm(
        lang === 'bg'
          ? 'Сигурни ли сте? Старият OBS stream key ще спре да работи при следващо свързване.'
          : 'Rotate stream key? The previous OBS key will immediately stop working.'
      )
    ) {
      return;
    }
    setBusy(true);
    try {
      const headers = {
        'Content-Type': 'application/json',
        ...(await adminAuthHeaders()),
      };
      const res = await fetch('/api/admin/live/credentials', {
        method: 'POST',
        headers,
        body: JSON.stringify({ streamPath: selectedSession?.stream_path || 'modabox-live' }),
      });
      const data = await res.json();
      if (data.success) {
        setIngest(data.ingest);
        setShowKey(true);
        notify('ok', lang === 'bg' ? 'Нов Stream Key е генериран!' : 'New stream key generated!');
      }
    } finally {
      setBusy(false);
    }
  };

  const handleFeatureProduct = async (productId: string) => {
    if (!selectedSession) {
      notify('err', lang === 'bg' ? 'Първо създайте LIVE сесия.' : 'Create a LIVE session first.');
      return;
    }
    setBusy(true);
    try {
      const headers = {
        'Content-Type': 'application/json',
        ...(await adminAuthHeaders()),
      };
      const res = await fetch('/api/admin/live/featured', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          sessionId: selectedSession.id,
          productId,
          hostNote: hostNote.trim() || null,
        }),
      });
      const data = await res.json();
      if (data.success) {
        setActiveFeatured(data.featuredProduct);
        setHostNote('');
        notify(
          'ok',
          lang === 'bg'
            ? 'Продуктът е показан на живо на всички зрители!'
            : 'Product pinned live for all viewers!'
        );
      } else {
        notify('err', data.error || 'Failed to feature product');
      }
    } finally {
      setBusy(false);
    }
  };

  const handleUnfeatureProduct = async () => {
    if (!selectedSession) return;
    setBusy(true);
    try {
      const headers = await adminAuthHeaders();
      await fetch(`/api/admin/live/featured?sessionId=${encodeURIComponent(selectedSession.id)}`, {
        method: 'DELETE',
        headers,
      });
      setActiveFeatured(null);
      notify('ok', lang === 'bg' ? 'Продуктът е премахнат от екрана.' : 'Product unfeatured.');
    } finally {
      setBusy(false);
    }
  };

  const handleSendHostMessage = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedSession || !hostMessageText.trim()) return;
    const headers = {
      'Content-Type': 'application/json',
      ...(await adminAuthHeaders()),
    };
    const res = await fetch('/api/live/chat', {
      method: 'POST',
      headers,
      body: JSON.stringify({
        sessionId: selectedSession.id,
        viewerKey: 'host',
        displayName: 'ModaBox',
        message: hostMessageText.trim(),
      }),
    });
    const data = await res.json();
    if (data.success) {
      setHostMessageText('');
    } else {
      notify('err', data.error || 'Failed to post host message');
    }
  };

  const handleModerate = async (payload: Record<string, unknown>) => {
    const headers = {
      'Content-Type': 'application/json',
      ...(await adminAuthHeaders()),
    };
    const res = await fetch('/api/admin/live/chat/moderate', {
      method: 'POST',
      headers,
      body: JSON.stringify(payload),
    });
    const data = await res.json();
    if (data.success && selectedSession) {
      await loadChatAndRestrictions(selectedSession.id);
      notify('ok', lang === 'bg' ? 'Модерацията е приложена.' : 'Moderation applied.');
    }
  };

  const handleSendNotification = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      const headers = {
        'Content-Type': 'application/json',
        ...(await adminAuthHeaders()),
      };
      const res = await fetch('/api/admin/live/notifications/send', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          sessionId: selectedSession?.id || null,
          type: notifType,
          title: notifTitle,
          body: notifBody,
        }),
      });
      const data = await res.json();
      if (data.success) {
        const r = data.result;
        notify(
          'ok',
          `Push: ${r.pushSent} sent (${r.pushFailed} failed) · Email: ${r.emailSent} sent`
        );
      } else {
        notify('err', data.error || 'Failed to send notifications');
      }
    } finally {
      setBusy(false);
    }
  };

  if (!authChecked) {
    return (
      <div className="flex min-h-screen items-center justify-center">
        <Loader2 className="h-8 w-8 animate-spin" />
      </div>
    );
  }

  const getMessageFlagInfo = (m: LiveChatMessage): { flagged: boolean; reason: string | null } => {
    if (m.is_host || m.is_moderated || dismissedFlagIds[m.id]) {
      return { flagged: false, reason: null };
    }
    if (m.is_flagged === true) {
      return { flagged: true, reason: m.flag_reason || null };
    }
    // Client-side fallback if DB column wasn't present on an older environment
    if (m.is_flagged === undefined) {
      const check = analyzeLiveChatProfanity(m.message, m.is_host);
      if (check.action === 'flag') {
        return { flagged: true, reason: check.reason };
      }
    }
    return { flagged: false, reason: null };
  };

  const flaggedCount = messages.reduce(
    (acc, m) => acc + (getMessageFlagInfo(m).flagged ? 1 : 0),
    0
  );

  const displayedModerationMessages = [...messages]
    .reverse()
    .filter((m) => (!showFlaggedOnly ? true : getMessageFlagInfo(m).flagged));

  return (
    <AdminLayout currentPath="/admin/live">
      <div className="mx-auto max-w-7xl px-4 py-6 sm:px-6 space-y-6">
        {/* Header & Primary Controls */}
        <div
          className="flex flex-col gap-4 rounded-2xl border p-5 sm:flex-row sm:items-center sm:justify-between"
          style={{
            backgroundColor: theme.colors.surface,
            borderColor: theme.colors.border,
          }}
        >
          <div className="space-y-1">
            <div className="flex items-center gap-2.5">
              <Radio className="h-5 w-5 text-red-600" />
              <h1 className="text-xl sm:text-2xl font-bold" style={{ color: theme.colors.text }}>
                ModaBox LIVE Studio
              </h1>
              {selectedSession && (
                <span
                  className={`rounded-full px-2.5 py-0.5 text-xs font-bold uppercase ${
                    selectedSession.status === 'live'
                      ? 'bg-red-600 text-white'
                      : selectedSession.status === 'scheduled'
                        ? 'bg-amber-100 text-amber-800'
                        : 'bg-neutral-200 text-neutral-700'
                  }`}
                >
                  {selectedSession.status}
                </span>
              )}
            </div>
            <p className="text-xs sm:text-sm" style={{ color: theme.colors.textSecondary }}>
              {lang === 'bg'
                ? 'Управлявайте самостоятелното LIVE излъчване, OBS ключовете, продуктите на живо и чата.'
                : 'Control your independent LIVE stream, OBS credentials, featured products, chat, and analytics.'}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* Active Viewer Counter */}
            <div
              className="inline-flex items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-semibold"
              style={{
                backgroundColor: theme.colors.secondary,
                borderColor: theme.colors.border,
                color: theme.colors.text,
              }}
            >
              <Users className="h-4 w-4" style={{ color: theme.colors.primary }} />
              {liveViewerCount} {lang === 'bg' ? 'онлайн' : 'live viewers'}
            </div>

            <Link
              href="/live"
              target="_blank"
              className="inline-flex items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-semibold transition hover:opacity-80"
              style={{ borderColor: theme.colors.border, color: theme.colors.text }}
            >
              /live
              <ExternalLink className="h-3.5 w-3.5" />
            </Link>

            {selectedSession?.status === 'live' ? (
              <button
                type="button"
                disabled={busy}
                onClick={() => handleSessionAction('stop')}
                className="inline-flex items-center gap-1.5 rounded-xl bg-red-600 px-4 py-2 text-xs font-semibold text-white transition hover:bg-red-700 disabled:opacity-50"
              >
                <Square className="h-3.5 w-3.5 fill-current" />
                {lang === 'bg' ? 'Спри LIVE' : 'Stop LIVE'}
              </button>
            ) : selectedSession ? (
              <button
                type="button"
                disabled={busy}
                onClick={() => handleSessionAction('start')}
                className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2 text-xs font-semibold text-white transition hover:bg-emerald-700 disabled:opacity-50"
              >
                <Play className="h-3.5 w-3.5 fill-current" />
                {lang === 'bg' ? 'Стартирай LIVE' : 'Go LIVE'}
              </button>
            ) : (
              <button
                type="button"
                disabled={busy}
                onClick={() => handleCreateSession(true)}
                className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2 text-xs font-semibold text-white transition hover:bg-emerald-700 disabled:opacity-50"
              >
                <Play className="h-3.5 w-3.5 fill-current" />
                {lang === 'bg' ? 'Нов LIVE сега' : 'Start New LIVE'}
              </button>
            )}
          </div>
        </div>

        {/* Toast Feedback */}
        {toast && (
          <div
            className={`rounded-xl border px-4 py-3 text-sm font-medium ${
              toast.type === 'ok'
                ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                : 'border-red-200 bg-red-50 text-red-800'
            }`}
          >
            {toast.text}
          </div>
        )}

        {/* Session Selector + Navigation Tabs */}
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex flex-wrap gap-1.5">
            {(
              [
                { id: 'studio', icon: Radio, label: lang === 'bg' ? 'Стрийм & OBS' : 'Stream & OBS' },
                { id: 'camera', icon: Smartphone, label: lang === 'bg' ? 'iPhone / Камера' : 'iPhone / Camera' },
                { id: 'products', icon: ShoppingBag, label: lang === 'bg' ? 'Продукти' : 'Products' },
                { id: 'chat', icon: MessageSquare, label: lang === 'bg' ? 'Чат модерация' : 'Chat & Mod' },
                { id: 'schedule', icon: Calendar, label: lang === 'bg' ? 'График & Известия' : 'Schedule & Alerts' },
                { id: 'analytics', icon: BarChart3, label: lang === 'bg' ? 'Аналитика' : 'Analytics' },
                { id: 'recordings', icon: Film, label: lang === 'bg' ? 'Записи' : 'Recordings' },
              ] as const
            ).map((tab) => {
              const Icon = tab.icon;
              const active = activeTab === tab.id;
              const badgeCount = tab.id === 'chat' ? flaggedCount : 0;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setActiveTab(tab.id)}
                  className="relative inline-flex items-center gap-1.5 rounded-xl border px-3.5 py-2 text-xs font-semibold transition"
                  style={{
                    backgroundColor: active ? theme.colors.primary : theme.colors.surface,
                    color: active ? '#ffffff' : theme.colors.text,
                    borderColor:
                      badgeCount > 0 && !active
                        ? '#dc2626'
                        : active
                          ? theme.colors.primary
                          : theme.colors.border,
                  }}
                >
                  <Icon className="h-3.5 w-3.5" />
                  {tab.label}
                  {badgeCount > 0 && (
                    <span
                      title={
                        lang === 'bg'
                          ? `${badgeCount} коментара за преглед`
                          : `${badgeCount} flagged comments to review`
                      }
                      className="ml-0.5 inline-flex h-5 min-w-[20px] items-center justify-center rounded-full bg-red-600 px-1.5 text-[10px] font-bold text-white shadow-sm ring-2 ring-white"
                    >
                      {badgeCount}
                    </span>
                  )}
                </button>
              );
            })}
          </div>

          {sessions.length > 0 && (
            <select
              value={selectedSession?.id || ''}
              onChange={(e) => setSelectedSessionId(e.target.value)}
              className="rounded-xl border px-3 py-2 text-xs font-medium"
              style={{
                backgroundColor: theme.colors.surface,
                borderColor: theme.colors.border,
                color: theme.colors.text,
              }}
            >
              {sessions.map((s) => (
                <option key={s.id} value={s.id}>
                  [{s.status.toUpperCase()}] {s.title}
                </option>
              ))}
            </select>
          )}
        </div>

        {/* TAB: IPHONE / BROWSER CAMERA (WebRTC WHIP) */}
        {activeTab === 'camera' && (
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
            <div className="lg:col-span-7">
              <MobileCameraBroadcaster
                whipPublishUrl={ingest?.whipPublishUrl || null}
                sessionStatus={selectedSession?.status || null}
                language={lang}
                onGoLiveSession={async (chosenOrientation) => {
                  if (!selectedSession) {
                    setOrientationInput(chosenOrientation);
                    await handleCreateSession(true);
                    return;
                  }
                  await handleSessionAction('update', {
                    orientation: chosenOrientation,
                  });
                  if (selectedSession.status !== 'live') {
                    await handleSessionAction('start');
                  }
                }}
                onStopLiveSession={async () => {
                  if (selectedSession?.status === 'live') {
                    await handleSessionAction('stop');
                  }
                }}
              />
            </div>

            {/* Companion Quick Controls while Broadcasting from Phone/Browser */}
            <div className="space-y-4 lg:col-span-5">
              {/* Quick Pin Product */}
              <div
                className="rounded-2xl border p-4 space-y-3"
                style={{
                  backgroundColor: theme.colors.surface,
                  borderColor: theme.colors.border,
                }}
              >
                <div className="flex items-center justify-between">
                  <h3 className="text-sm font-semibold" style={{ color: theme.colors.text }}>
                    {lang === 'bg' ? 'Бърз избор на продукт' : 'Quick Feature Product'}
                  </h3>
                  {activeFeatured && (
                    <button
                      type="button"
                      onClick={handleUnfeatureProduct}
                      className="text-xs font-semibold text-red-600 hover:underline"
                    >
                      {lang === 'bg' ? 'Свали' : 'Unpin'}
                    </button>
                  )}
                </div>

                {activeFeatured && (
                  <div
                    className="flex items-center gap-2.5 rounded-xl border p-2.5 text-xs"
                    style={{
                      backgroundColor: theme.colors.secondary,
                      borderColor: theme.colors.primary,
                    }}
                  >
                    <div className="relative h-10 w-8 shrink-0 overflow-hidden rounded bg-neutral-100">
                      <Image
                        src={activeFeatured.imageUrl}
                        alt={activeFeatured.name}
                        fill
                        sizes="32px"
                        className="object-cover"
                      />
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="truncate font-semibold" style={{ color: theme.colors.text }}>
                        {activeFeatured.name}
                      </p>
                      <p className="font-bold" style={{ color: theme.colors.primary }}>
                        €{activeFeatured.price.toFixed(2)}
                      </p>
                    </div>
                  </div>
                )}

                <input
                  type="text"
                  value={productQuery}
                  onChange={(e) => setProductQuery(e.target.value)}
                  placeholder={lang === 'bg' ? 'Търси продукт...' : 'Search product...'}
                  className="w-full rounded-xl border px-3 py-2 text-xs"
                  style={{
                    backgroundColor: theme.colors.background,
                    borderColor: theme.colors.border,
                    color: theme.colors.text,
                  }}
                />

                <div className="max-h-52 space-y-1.5 overflow-y-auto">
                  {catalog.slice(0, 8).map((item) => (
                    <div
                      key={item.productId}
                      className="flex items-center justify-between gap-2 rounded-xl border p-2 text-xs"
                      style={{ borderColor: theme.colors.border }}
                    >
                      <div className="min-w-0 flex-1">
                        <p className="truncate font-medium" style={{ color: theme.colors.text }}>
                          {item.name}
                        </p>
                        <p className="text-[11px]" style={{ color: theme.colors.textSecondary }}>
                          €{item.price.toFixed(2)} · {lang === 'bg' ? 'Нал.' : 'Qty'}: {item.totalStock}
                        </p>
                      </div>
                      <button
                        type="button"
                        disabled={busy || !selectedSession}
                        onClick={() => handleFeatureProduct(item.productId)}
                        className="shrink-0 rounded-lg px-2.5 py-1 text-[11px] font-semibold text-white disabled:opacity-50"
                        style={{ backgroundColor: theme.colors.primary }}
                      >
                        {lang === 'bg' ? 'Покажи' : 'Pin'}
                      </button>
                    </div>
                  ))}
                </div>
              </div>

              {/* Recent Live Comments Monitor */}
              <div
                className="rounded-2xl border p-4 space-y-2.5"
                style={{
                  backgroundColor: theme.colors.surface,
                  borderColor: theme.colors.border,
                }}
              >
                <h3 className="text-sm font-semibold" style={{ color: theme.colors.text }}>
                  {lang === 'bg' ? 'Последни коментари' : 'Live Comments'} ({messages.length})
                </h3>
                <div className="max-h-48 space-y-1.5 overflow-y-auto text-xs">
                  {messages.length === 0 ? (
                    <p style={{ color: theme.colors.textSecondary }}>
                      {lang === 'bg' ? 'Няма коментари все още.' : 'No comments yet.'}
                    </p>
                  ) : (
                    messages.slice(-8).map((m) => (
                      <div
                        key={m.id}
                        className="rounded-lg px-2.5 py-1.5"
                        style={{ backgroundColor: theme.colors.background }}
                      >
                        <span className="font-semibold" style={{ color: theme.colors.text }}>
                          {m.display_name}:{' '}
                        </span>
                        <span style={{ color: theme.colors.text }}>{m.message}</span>
                      </div>
                    ))
                  )}
                </div>
              </div>
            </div>
          </div>
        )}

        {/* TAB 1: STREAM & OBS */}
        {activeTab === 'studio' && (
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
            {/* Stream Preview */}
            <div
              className="space-y-4 rounded-2xl border p-5 lg:col-span-7"
              style={{
                backgroundColor: theme.colors.surface,
                borderColor: theme.colors.border,
              }}
            >
              <div className="flex items-center justify-between">
                <h2 className="text-base font-semibold" style={{ color: theme.colors.text }}>
                  {lang === 'bg' ? 'Преглед на излъчването' : 'Broadcast Preview'}
                </h2>
                <span className="text-xs" style={{ color: theme.colors.textSecondary }}>
                  Health: <strong>{playerHealth}</strong>
                </span>
              </div>

              <LiveVideoPlayer
                playback={playback}
                sessionStatus={selectedSession?.status || null}
                sessionTitle={selectedSession?.title}
                scheduledAt={selectedSession?.scheduled_at}
                language={lang}
                compact
                onStatusChange={setPlayerHealth}
              />

              {/* Demo / Test HLS Override & Orientation */}
              {selectedSession && (
                <div
                  className="space-y-3 rounded-xl border p-4"
                  style={{
                    backgroundColor: theme.colors.secondary,
                    borderColor: theme.colors.border,
                  }}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-semibold" style={{ color: theme.colors.text }}>
                      {lang === 'bg'
                        ? 'Тестов / Демо HLS поток (за тест без VPS)'
                        : 'Demo / Override HLS URL (optional for testing without VPS)'}
                    </span>
                    <button
                      type="button"
                      onClick={() => setCustomHlsInput(DEMO_TEST_HLS_URL)}
                      className="text-[11px] font-semibold underline"
                      style={{ color: theme.colors.primary }}
                    >
                      {lang === 'bg' ? 'Попълни примерен тест поток' : 'Use sample test stream'}
                    </button>
                  </div>
                  <div className="flex flex-col gap-2 sm:flex-row">
                    <input
                      type="url"
                      value={customHlsInput}
                      onChange={(e) => setCustomHlsInput(e.target.value)}
                      placeholder="https://...m3u8 (leave blank to use MediaMTX)"
                      className="flex-1 rounded-xl border px-3 py-2 text-xs"
                      style={{
                        backgroundColor: theme.colors.surface,
                        borderColor: theme.colors.border,
                        color: theme.colors.text,
                      }}
                    />
                    <select
                      value={orientationInput}
                      onChange={(e) =>
                        setOrientationInput(e.target.value as 'landscape' | 'portrait')
                      }
                      className="rounded-xl border px-3 py-2 text-xs"
                      style={{
                        backgroundColor: theme.colors.surface,
                        borderColor: theme.colors.border,
                        color: theme.colors.text,
                      }}
                    >
                      <option value="landscape">16:9 Landscape</option>
                      <option value="portrait">9:16 Vertical (Mobile)</option>
                    </select>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() =>
                        handleSessionAction('update', {
                          customHlsUrl: customHlsInput.trim() || null,
                          orientation: orientationInput,
                        })
                      }
                      className="rounded-xl px-4 py-2 text-xs font-semibold text-white"
                      style={{ backgroundColor: theme.colors.primary }}
                    >
                      {lang === 'bg' ? 'Запази' : 'Save'}
                    </button>
                  </div>
                </div>
              )}
            </div>

            {/* OBS Credentials & Settings */}
            <div
              className="space-y-4 rounded-2xl border p-5 lg:col-span-5"
              style={{
                backgroundColor: theme.colors.surface,
                borderColor: theme.colors.border,
              }}
            >
              <div className="flex items-center justify-between">
                <h2 className="text-base font-semibold" style={{ color: theme.colors.text }}>
                  OBS Studio Ingest (MediaMTX)
                </h2>
                <button
                  type="button"
                  disabled={busy}
                  onClick={handleRotateKey}
                  className="inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-[11px] font-semibold text-amber-700 hover:bg-amber-50"
                  style={{ borderColor: theme.colors.border }}
                >
                  <RefreshCw className="h-3 w-3" />
                  {lang === 'bg' ? 'Смени ключ' : 'Rotate Key'}
                </button>
              </div>

              {ingest && (
                <div className="space-y-3 text-xs">
                  <div>
                    <label className="mb-1 block font-medium" style={{ color: theme.colors.textSecondary }}>
                      OBS Server URL (RTMP)
                    </label>
                    <div className="flex gap-1.5">
                      <input
                        readOnly
                        value={ingest.rtmpServerUrl}
                        className="flex-1 rounded-xl border px-3 py-2 font-mono text-xs"
                        style={{
                          backgroundColor: theme.colors.background,
                          borderColor: theme.colors.border,
                          color: theme.colors.text,
                        }}
                      />
                      <button
                        type="button"
                        onClick={() => copyText('rtmp', ingest.rtmpServerUrl)}
                        className="rounded-xl border px-3"
                        style={{ borderColor: theme.colors.border, color: theme.colors.text }}
                      >
                        {copiedField === 'rtmp' ? <Check className="h-4 w-4 text-emerald-600" /> : <Copy className="h-4 w-4" />}
                      </button>
                    </div>
                  </div>

                  <div>
                    <label className="mb-1 block font-medium" style={{ color: theme.colors.textSecondary }}>
                      OBS Stream Key (Path + Token)
                    </label>
                    <div className="flex gap-1.5">
                      <input
                        readOnly
                        type={showKey ? 'text' : 'password'}
                        value={ingest.obsStreamKey}
                        className="flex-1 rounded-xl border px-3 py-2 font-mono text-xs"
                        style={{
                          backgroundColor: theme.colors.background,
                          borderColor: theme.colors.border,
                          color: theme.colors.text,
                        }}
                      />
                      <button
                        type="button"
                        onClick={() => setShowKey((v) => !v)}
                        className="rounded-xl border px-2.5"
                        style={{ borderColor: theme.colors.border, color: theme.colors.text }}
                      >
                        {showKey ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                      </button>
                      <button
                        type="button"
                        onClick={() => copyText('key', ingest.obsStreamKey)}
                        className="rounded-xl border px-3"
                        style={{ borderColor: theme.colors.border, color: theme.colors.text }}
                      >
                        {copiedField === 'key' ? <Check className="h-4 w-4 text-emerald-600" /> : <Copy className="h-4 w-4" />}
                      </button>
                    </div>
                    <p className="mt-1 text-[11px] text-amber-700">
                      {lang === 'bg'
                        ? 'Никога не споделяйте този ключ публично. Променя се мигновено без рестарт на MediaMTX.'
                        : 'Never share publicly. Key rotation takes effect immediately via MediaMTX webhook.'}
                    </p>
                  </div>

                  <div
                    className="rounded-xl border p-3.5 space-y-1.5"
                    style={{
                      backgroundColor: theme.colors.secondary,
                      borderColor: theme.colors.border,
                    }}
                  >
                    <p className="font-semibold" style={{ color: theme.colors.text }}>
                      {lang === 'bg' ? 'Препоръчителни OBS настройки' : 'Recommended OBS Settings'}
                    </p>
                    <div className="grid grid-cols-2 gap-1.5 text-[11px]" style={{ color: theme.colors.textSecondary }}>
                      <span>Resolution: <strong>{ingest.recommendedSettings.resolution}</strong></span>
                      <span>FPS: <strong>{ingest.recommendedSettings.fps}</strong></span>
                      <span>Video: <strong>{ingest.recommendedSettings.videoBitrateKbps} Kbps</strong></span>
                      <span>Audio: <strong>{ingest.recommendedSettings.audioBitrateKbps} Kbps</strong></span>
                      <span>Keyframe: <strong>{ingest.recommendedSettings.keyframeIntervalSec}s</strong></span>
                      <span>B-Frames: <strong>{ingest.recommendedSettings.bFrames}</strong></span>
                    </div>
                  </div>
                </div>
              )}
            </div>
          </div>
        )}

        {/* TAB 2: FEATURED PRODUCTS */}
        {activeTab === 'products' && (
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
            {/* Currently Featured */}
            <div
              className="space-y-4 rounded-2xl border p-5 lg:col-span-5"
              style={{
                backgroundColor: theme.colors.surface,
                borderColor: theme.colors.border,
              }}
            >
              <div className="flex items-center justify-between">
                <h2 className="text-base font-semibold" style={{ color: theme.colors.text }}>
                  {lang === 'bg' ? 'Активен продукт на екрана' : 'Currently Featured Live'}
                </h2>
                {activeFeatured && (
                  <button
                    type="button"
                    onClick={handleUnfeatureProduct}
                    className="text-xs font-semibold text-red-600 hover:underline"
                  >
                    {lang === 'bg' ? 'Свали от екрана' : 'Unfeature'}
                  </button>
                )}
              </div>

              {activeFeatured ? (
                <div
                  className="rounded-xl border p-4 space-y-3"
                  style={{
                    backgroundColor: theme.colors.secondary,
                    borderColor: theme.colors.border,
                  }}
                >
                  <div className="flex gap-3">
                    <div className="relative h-20 w-16 shrink-0 overflow-hidden rounded-lg bg-neutral-100">
                      <Image
                        src={activeFeatured.imageUrl}
                        alt={activeFeatured.name}
                        fill
                        sizes="64px"
                        className="object-cover"
                      />
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="font-semibold text-sm" style={{ color: theme.colors.text }}>
                        {activeFeatured.name}
                      </p>
                      <p className="mt-0.5 text-sm font-bold" style={{ color: theme.colors.primary }}>
                        €{activeFeatured.price.toFixed(2)}
                      </p>
                      <p className="mt-1 text-xs" style={{ color: theme.colors.textSecondary }}>
                        {lang === 'bg' ? 'Обща наличност:' : 'Total stock:'}{' '}
                        <strong>{activeFeatured.totalStock}</strong>
                      </p>
                    </div>
                  </div>

                  {activeFeatured.availableSizes.length > 0 && (
                    <div className="flex flex-wrap gap-1.5">
                      {activeFeatured.availableSizes.map((s) => (
                        <span
                          key={s.variantId}
                          className="rounded-md border px-2 py-0.5 text-[11px] font-medium"
                          style={{
                            borderColor: theme.colors.border,
                            backgroundColor: theme.colors.surface,
                            color: s.inStock ? theme.colors.text : '#dc2626',
                          }}
                        >
                          {s.size}: {s.quantity}
                        </span>
                      ))}
                    </div>
                  )}
                </div>
              ) : (
                <p className="text-xs" style={{ color: theme.colors.textSecondary }}>
                  {lang === 'bg'
                    ? 'Няма избран продукт. Изберете от каталога вдясно.'
                    : 'No product featured yet. Select one from your catalog.'}
                </p>
              )}

              <div>
                <label className="mb-1 block text-xs font-medium" style={{ color: theme.colors.textSecondary }}>
                  {lang === 'bg'
                    ? 'Бележка от водещия (показва се със следващия продукт)'
                    : 'Host note (shown when featuring next product)'}
                </label>
                <input
                  type="text"
                  maxLength={180}
                  value={hostNote}
                  onChange={(e) => setHostNote(e.target.value)}
                  placeholder={
                    lang === 'bg'
                      ? 'напр. Моделът носи размер M · Намален само по време на LIVE'
                      : 'e.g. Model wears size M · Limited LIVE quantity'
                  }
                  className="w-full rounded-xl border px-3 py-2 text-xs"
                  style={{
                    backgroundColor: theme.colors.background,
                    borderColor: theme.colors.border,
                    color: theme.colors.text,
                  }}
                />
              </div>
            </div>

            {/* Catalog Search */}
            <div
              className="space-y-4 rounded-2xl border p-5 lg:col-span-7"
              style={{
                backgroundColor: theme.colors.surface,
                borderColor: theme.colors.border,
              }}
            >
              <div className="relative">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 opacity-50" />
                <input
                  type="text"
                  value={productQuery}
                  onChange={(e) => setProductQuery(e.target.value)}
                  placeholder={
                    lang === 'bg'
                      ? 'Търсете продукт по име или SKU...'
                      : 'Search Modabox catalog by name or SKU...'
                  }
                  className="w-full rounded-xl border py-2.5 pl-9 pr-3 text-sm"
                  style={{
                    backgroundColor: theme.colors.background,
                    borderColor: theme.colors.border,
                    color: theme.colors.text,
                  }}
                />
              </div>

              <div className="max-h-[480px] space-y-2.5 overflow-y-auto pr-1">
                {catalog.map((item) => {
                  const isActive = activeFeatured?.productId === item.productId;
                  return (
                    <div
                      key={item.productId}
                      className="flex items-center gap-3 rounded-xl border p-3"
                      style={{
                        backgroundColor: isActive ? theme.colors.secondary : theme.colors.background,
                        borderColor: isActive ? theme.colors.primary : theme.colors.border,
                      }}
                    >
                      <div className="relative h-14 w-12 shrink-0 overflow-hidden rounded-lg bg-neutral-100">
                        <Image
                          src={item.imageUrl}
                          alt={item.name}
                          fill
                          sizes="48px"
                          className="object-cover"
                        />
                      </div>
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-semibold" style={{ color: theme.colors.text }}>
                          {item.name}
                        </p>
                        <div className="mt-0.5 flex flex-wrap items-center gap-2 text-xs" style={{ color: theme.colors.textSecondary }}>
                          <span className="font-bold" style={{ color: theme.colors.text }}>
                            €{item.price.toFixed(2)}
                          </span>
                          <span>•</span>
                          <span>
                            {lang === 'bg' ? 'Наличност' : 'Stock'}: <strong>{item.totalStock}</strong>
                          </span>
                          {item.sizes.length > 0 && (
                            <span className="truncate text-[11px]">
                              ({item.sizes.map((s) => `${s.size}:${s.qty}`).join(', ')})
                            </span>
                          )}
                        </div>
                      </div>
                      <button
                        type="button"
                        disabled={busy || !selectedSession}
                        onClick={() => handleFeatureProduct(item.productId)}
                        className="inline-flex shrink-0 items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-semibold text-white transition hover:opacity-90 disabled:opacity-50"
                        style={{ backgroundColor: theme.colors.primary }}
                      >
                        <Sparkles className="h-3.5 w-3.5" />
                        {isActive
                          ? lang === 'bg'
                            ? 'Активен'
                            : 'Active'
                          : lang === 'bg'
                            ? 'Покажи LIVE'
                            : 'Feature'}
                      </button>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        )}

        {/* TAB 3: CHAT MODERATION */}
        {activeTab === 'chat' && (
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
            <div
              className="space-y-4 rounded-2xl border p-5 lg:col-span-8"
              style={{
                backgroundColor: theme.colors.surface,
                borderColor: theme.colors.border,
              }}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="text-base font-semibold" style={{ color: theme.colors.text }}>
                    {lang === 'bg' ? 'Чат на живо и модерация' : 'Live Chat Moderation'}
                  </h2>
                  {flaggedCount > 0 && (
                    <button
                      type="button"
                      onClick={() => setShowFlaggedOnly((v) => !v)}
                      className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-bold transition ${
                        showFlaggedOnly
                          ? 'bg-red-600 text-white'
                          : 'bg-red-100 text-red-700 hover:bg-red-200'
                      }`}
                    >
                      <ShieldAlert className="h-3.5 w-3.5" />
                      {lang === 'bg'
                        ? `За преглед (${flaggedCount})`
                        : `Flagged (${flaggedCount})`}
                    </button>
                  )}
                </div>
                {selectedSession && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() =>
                      handleSessionAction('toggle_chat', {
                        chatEnabled: !selectedSession.chat_enabled,
                      })
                    }
                    className="inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-semibold"
                    style={{
                      borderColor: theme.colors.border,
                      backgroundColor: selectedSession.chat_enabled
                        ? theme.colors.secondary
                        : '#fee2e2',
                      color: selectedSession.chat_enabled ? theme.colors.text : '#991b1b',
                    }}
                  >
                    {selectedSession.chat_enabled ? (
                      <>
                        <MessageSquareOff className="h-3.5 w-3.5" />
                        {lang === 'bg' ? 'Спри чата временно' : 'Pause Chat'}
                      </>
                    ) : (
                      <>
                        <MessageSquare className="h-3.5 w-3.5" />
                        {lang === 'bg' ? 'Включи чата' : 'Resume Chat'}
                      </>
                    )}
                  </button>
                )}
              </div>

              {/* Host Reply Bar */}
              <form onSubmit={handleSendHostMessage} className="flex gap-2">
                <input
                  type="text"
                  maxLength={300}
                  value={hostMessageText}
                  onChange={(e) => setHostMessageText(e.target.value)}
                  placeholder={
                    lang === 'bg'
                      ? 'Напишете съобщение като Водещ (ModaBox)...'
                      : 'Post official host message...'
                  }
                  className="flex-1 rounded-xl border px-3 py-2 text-sm"
                  style={{
                    backgroundColor: theme.colors.background,
                    borderColor: theme.colors.border,
                    color: theme.colors.text,
                  }}
                />
                <button
                  type="submit"
                  disabled={!selectedSession || !hostMessageText.trim()}
                  className="inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-semibold text-white disabled:opacity-50"
                  style={{ backgroundColor: theme.colors.primary }}
                >
                  <Send className="h-3.5 w-3.5" />
                  {lang === 'bg' ? 'Изпрати' : 'Send'}
                </button>
              </form>

              {/* Messages Moderation List */}
              <div className="max-h-[460px] space-y-2 overflow-y-auto pr-1">
                {displayedModerationMessages.length === 0 ? (
                  <p className="py-8 text-center text-xs" style={{ color: theme.colors.textSecondary }}>
                    {showFlaggedOnly
                      ? lang === 'bg'
                        ? 'Няма сигнализирани коментари.'
                        : 'No flagged comments.'
                      : lang === 'bg'
                        ? 'Все още няма коментари.'
                        : 'No comments yet.'}
                  </p>
                ) : (
                  displayedModerationMessages.map((m) => {
                    const flagInfo = getMessageFlagInfo(m);
                    return (
                    <div
                      key={m.id}
                      className="flex items-start justify-between gap-3 rounded-xl border p-3 text-xs"
                      style={{
                        backgroundColor: flagInfo.flagged
                          ? '#fef2f2'
                          : m.is_pinned
                            ? theme.colors.secondary
                            : theme.colors.background,
                        borderColor: flagInfo.flagged
                          ? '#dc2626'
                          : m.is_pinned
                            ? theme.colors.primary
                            : theme.colors.border,
                      }}
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-semibold" style={{ color: theme.colors.text }}>
                            {m.display_name}
                          </span>
                          {m.is_host && (
                            <span className="rounded bg-neutral-900 px-1.5 py-0.5 text-[10px] font-bold text-white">
                              HOST
                            </span>
                          )}
                          {m.is_pinned && (
                            <span className="rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-bold text-amber-800">
                              PINNED
                            </span>
                          )}
                          {flagInfo.flagged && (
                            <span className="inline-flex items-center gap-1 rounded bg-red-600 px-1.5 py-0.5 text-[10px] font-bold text-white">
                              <ShieldAlert className="h-2.5 w-2.5" />
                              {lang === 'bg' ? 'СИГНАЛ' : 'FLAGGED'}
                              {flagInfo.reason ? `: ${flagInfo.reason}` : ''}
                            </span>
                          )}
                        </div>
                        <p className="mt-1 break-words" style={{ color: theme.colors.text }}>
                          {m.message}
                        </p>
                      </div>

                      <div className="flex shrink-0 items-center gap-1">
                        {flagInfo.flagged && (
                          <button
                            type="button"
                            title={lang === 'bg' ? 'Одобри (премахни сигнала)' : 'Approve (dismiss flag)'}
                            onClick={() => {
                              setDismissedFlagIds((prev) => ({ ...prev, [m.id]: true }));
                              void handleModerate({ action: 'dismiss_flag', messageId: m.id });
                            }}
                            className="rounded-lg border border-emerald-300 bg-emerald-50 p-1.5 text-emerald-700 hover:bg-emerald-100"
                          >
                            <Check className="h-3.5 w-3.5" />
                          </button>
                        )}
                        <button
                          type="button"
                          title={m.is_pinned ? 'Unpin' : 'Pin comment'}
                          onClick={() =>
                            handleModerate(
                              m.is_pinned
                                ? { action: 'unpin', sessionId: selectedSession?.id }
                                : { action: 'pin', sessionId: selectedSession?.id, messageId: m.id }
                            )
                          }
                          className="rounded-lg border p-1.5 hover:opacity-75"
                          style={{ borderColor: theme.colors.border, color: theme.colors.text }}
                        >
                          <Pin className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          title="Delete comment"
                          onClick={() => handleModerate({ action: 'delete', messageId: m.id })}
                          className="rounded-lg border p-1.5 text-red-600 hover:bg-red-50"
                          style={{ borderColor: theme.colors.border }}
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                        {!m.is_host && (
                          <button
                            type="button"
                            title="Mute user for 15 minutes"
                            onClick={() =>
                              handleModerate({
                                action: 'restrict',
                                sessionId: selectedSession?.id,
                                viewerKey: m.viewer_key,
                                displayName: m.display_name,
                                durationMinutes: 15,
                              })
                            }
                            className="rounded-lg border p-1.5 text-amber-700 hover:bg-amber-50"
                            style={{ borderColor: theme.colors.border }}
                          >
                            <Ban className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </div>
                    </div>
                  );
                  })
                )}
              </div>
            </div>

            {/* Active Restrictions */}
            <div
              className="space-y-3 rounded-2xl border p-5 lg:col-span-4"
              style={{
                backgroundColor: theme.colors.surface,
                borderColor: theme.colors.border,
              }}
            >
              <div className="flex items-center gap-2">
                <ShieldAlert className="h-4 w-4 text-amber-600" />
                <h2 className="text-sm font-semibold" style={{ color: theme.colors.text }}>
                  {lang === 'bg' ? 'Ограничени потребители' : 'Restricted Users'}
                </h2>
              </div>
              {restrictions.length === 0 ? (
                <p className="text-xs" style={{ color: theme.colors.textSecondary }}>
                  {lang === 'bg' ? 'Няма активни ограничения.' : 'No active chat restrictions.'}
                </p>
              ) : (
                <div className="space-y-2">
                  {restrictions.map((r) => (
                    <div
                      key={r.id}
                      className="flex items-center justify-between gap-2 rounded-xl border p-2.5 text-xs"
                      style={{ borderColor: theme.colors.border }}
                    >
                      <div className="min-w-0">
                        <p className="truncate font-semibold" style={{ color: theme.colors.text }}>
                          {r.display_name || r.viewer_key}
                        </p>
                        {r.expires_at && (
                          <p className="text-[10px]" style={{ color: theme.colors.textSecondary }}>
                            Until {new Date(r.expires_at).toLocaleTimeString()}
                          </p>
                        )}
                      </div>
                      <button
                        type="button"
                        onClick={() => handleModerate({ action: 'unrestrict', restrictionId: r.id })}
                        className="text-xs font-semibold text-emerald-700 hover:underline"
                      >
                        {lang === 'bg' ? 'Премахни' : 'Unban'}
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}

        {/* TAB 4: SCHEDULE & NOTIFICATIONS */}
        {activeTab === 'schedule' && (
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
            {/* Create / Schedule Broadcast */}
            <div
              className="space-y-4 rounded-2xl border p-5 lg:col-span-6"
              style={{
                backgroundColor: theme.colors.surface,
                borderColor: theme.colors.border,
              }}
            >
              <h2 className="text-base font-semibold" style={{ color: theme.colors.text }}>
                {lang === 'bg' ? 'Създай / Планирай LIVE излъчване' : 'Schedule / Create Broadcast'}
              </h2>
              <div className="space-y-3">
                <input
                  type="text"
                  value={newTitle}
                  onChange={(e) => setNewTitle(e.target.value)}
                  placeholder={lang === 'bg' ? 'Заглавие (напр. Пролетна колекция LIVE)' : 'Broadcast title'}
                  className="w-full rounded-xl border px-3 py-2 text-sm"
                  style={{
                    backgroundColor: theme.colors.background,
                    borderColor: theme.colors.border,
                    color: theme.colors.text,
                  }}
                />
                <textarea
                  rows={3}
                  value={newDesc}
                  onChange={(e) => setNewDesc(e.target.value)}
                  placeholder={lang === 'bg' ? 'Кратко описание...' : 'Description...'}
                  className="w-full rounded-xl border px-3 py-2 text-sm"
                  style={{
                    backgroundColor: theme.colors.background,
                    borderColor: theme.colors.border,
                    color: theme.colors.text,
                  }}
                />
                <div>
                  <label className="mb-1 block text-xs" style={{ color: theme.colors.textSecondary }}>
                    {lang === 'bg' ? 'Дата и час (за планиране)' : 'Scheduled Date & Time'}
                  </label>
                  <input
                    type="datetime-local"
                    value={newScheduledAt}
                    onChange={(e) => setNewScheduledAt(e.target.value)}
                    className="w-full rounded-xl border px-3 py-2 text-sm"
                    style={{
                      backgroundColor: theme.colors.background,
                      borderColor: theme.colors.border,
                      color: theme.colors.text,
                    }}
                  />
                </div>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => handleCreateSession(false)}
                    className="rounded-xl border px-4 py-2 text-xs font-semibold"
                    style={{ borderColor: theme.colors.border, color: theme.colors.text }}
                  >
                    {lang === 'bg' ? 'Запази като предстоящо' : 'Save as Scheduled'}
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => handleCreateSession(true)}
                    className="rounded-xl px-4 py-2 text-xs font-semibold text-white"
                    style={{ backgroundColor: theme.colors.primary }}
                  >
                    {lang === 'bg' ? 'Създай и стартирай LIVE' : 'Create & Go LIVE Now'}
                  </button>
                </div>
              </div>
            </div>

            {/* Notification Campaigns */}
            <div
              className="space-y-4 rounded-2xl border p-5 lg:col-span-6"
              style={{
                backgroundColor: theme.colors.surface,
                borderColor: theme.colors.border,
              }}
            >
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <Bell className="h-4 w-4" style={{ color: theme.colors.primary }} />
                  <h2 className="text-base font-semibold" style={{ color: theme.colors.text }}>
                    {lang === 'bg' ? 'Изпрати LIVE известие' : 'Send Notification Campaign'}
                  </h2>
                </div>
                <span className="text-xs font-semibold" style={{ color: theme.colors.textSecondary }}>
                  Push: {subscribers.push} · Email: {subscribers.email}
                </span>
              </div>

              <form onSubmit={handleSendNotification} className="space-y-3">
                <select
                  value={notifType}
                  onChange={(e) => setNotifType(e.target.value as 'live_started' | 'upcoming')}
                  className="w-full rounded-xl border px-3 py-2 text-xs"
                  style={{
                    backgroundColor: theme.colors.background,
                    borderColor: theme.colors.border,
                    color: theme.colors.text,
                  }}
                >
                  <option value="live_started">
                    {lang === 'bg' ? 'LIVE излъчването започна' : 'LIVE Started Alert'}
                  </option>
                  <option value="upcoming">
                    {lang === 'bg' ? 'Напомняне за предстоящ LIVE' : 'Upcoming Broadcast Reminder'}
                  </option>
                </select>
                <input
                  type="text"
                  required
                  value={notifTitle}
                  onChange={(e) => setNotifTitle(e.target.value)}
                  className="w-full rounded-xl border px-3 py-2 text-sm"
                  style={{
                    backgroundColor: theme.colors.background,
                    borderColor: theme.colors.border,
                    color: theme.colors.text,
                  }}
                />
                <textarea
                  rows={3}
                  required
                  value={notifBody}
                  onChange={(e) => setNotifBody(e.target.value)}
                  className="w-full rounded-xl border px-3 py-2 text-sm"
                  style={{
                    backgroundColor: theme.colors.background,
                    borderColor: theme.colors.border,
                    color: theme.colors.text,
                  }}
                />
                <button
                  type="submit"
                  disabled={busy}
                  className="inline-flex items-center gap-2 rounded-xl px-5 py-2.5 text-xs font-semibold text-white disabled:opacity-50"
                  style={{ backgroundColor: theme.colors.primary }}
                >
                  <Bell className="h-3.5 w-3.5" />
                  {lang === 'bg'
                    ? `Изпрати до ${subscribers.total} абонати`
                    : `Notify ${subscribers.total} Subscribers`}
                </button>
              </form>
            </div>
          </div>
        )}

        {/* TAB 5: ANALYTICS */}
        {activeTab === 'analytics' && analytics && (
          <div className="space-y-6">
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
              {[
                { label: lang === 'bg' ? 'Пикови зрители' : 'Peak Viewers', value: analytics.peakViewers },
                { label: lang === 'bg' ? 'Уникални зрители' : 'Unique Viewers', value: analytics.uniqueViewers },
                {
                  label: lang === 'bg' ? 'Средно гледане' : 'Avg Watch Time',
                  value: `${Math.floor(analytics.averageDurationSeconds / 60)}m ${analytics.averageDurationSeconds % 60}s`,
                },
                { label: lang === 'bg' ? 'Коментари' : 'Chat Messages', value: analytics.chatMessages },
                { label: lang === 'bg' ? 'Кликове на продукти' : 'Product Clicks', value: analytics.productClicks },
                { label: lang === 'bg' ? 'Добавени в количка' : 'Add to Cart', value: analytics.addToCartEvents },
                { label: lang === 'bg' ? 'Започнати поръчки' : 'Checkout Starts', value: analytics.checkoutStarts },
                { label: lang === 'bg' ? 'Поръчки от LIVE' : 'LIVE Orders', value: analytics.ordersCount },
                { label: lang === 'bg' ? 'Конверсия' : 'Conversion', value: `${analytics.conversionRatePercent}%` },
                { label: lang === 'bg' ? 'Приход от LIVE' : 'LIVE Revenue', value: `€${analytics.revenueEur.toFixed(2)}` },
              ].map((stat) => (
                <div
                  key={stat.label}
                  className="rounded-2xl border p-4"
                  style={{
                    backgroundColor: theme.colors.surface,
                    borderColor: theme.colors.border,
                  }}
                >
                  <p className="text-[11px]" style={{ color: theme.colors.textSecondary }}>
                    {stat.label}
                  </p>
                  <p className="mt-1 text-xl font-bold" style={{ color: theme.colors.text }}>
                    {stat.value}
                  </p>
                </div>
              ))}
            </div>

            {/* UTM Traffic Sources */}
            <div
              className="rounded-2xl border p-5"
              style={{
                backgroundColor: theme.colors.surface,
                borderColor: theme.colors.border,
              }}
            >
              <h3 className="mb-3 text-sm font-semibold" style={{ color: theme.colors.text }}>
                {lang === 'bg'
                  ? 'Източници на трафик (UTM / TikTok привличане)'
                  : 'Traffic Sources (UTM / TikTok Acquisition)'}
              </h3>
              {analytics.trafficSources.length === 0 ? (
                <p className="text-xs" style={{ color: theme.colors.textSecondary }}>
                  {lang === 'bg'
                    ? 'Все още няма отчетени посещения за тази сесия.'
                    : 'No traffic data recorded yet for this session.'}
                </p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead>
                      <tr className="border-b" style={{ borderColor: theme.colors.border, color: theme.colors.textSecondary }}>
                        <th className="py-2 pr-4">Source</th>
                        <th className="py-2 pr-4">Medium</th>
                        <th className="py-2 pr-4">Campaign</th>
                        <th className="py-2 pr-4">Joins</th>
                        <th className="py-2 pr-4">Orders</th>
                        <th className="py-2">Revenue</th>
                      </tr>
                    </thead>
                    <tbody>
                      {analytics.trafficSources.map((src, idx) => (
                        <tr
                          key={`${src.source}-${src.campaign}-${idx}`}
                          className="border-b"
                          style={{ borderColor: theme.colors.border, color: theme.colors.text }}
                        >
                          <td className="py-2 pr-4 font-semibold">{src.source}</td>
                          <td className="py-2 pr-4">{src.medium}</td>
                          <td className="py-2 pr-4">{src.campaign}</td>
                          <td className="py-2 pr-4">{src.joins}</td>
                          <td className="py-2 pr-4">{src.orders}</td>
                          <td className="py-2 font-semibold">€{src.revenueEur.toFixed(2)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>
        )}

        {/* TAB 6: SAVED RECORDINGS (LAST 3 STREAMS FROM VPS) */}
        {activeTab === 'recordings' && (
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
            {/* Inline Video Player */}
            <div
              className="space-y-4 rounded-2xl border p-5 lg:col-span-7"
              style={{
                backgroundColor: theme.colors.surface,
                borderColor: theme.colors.border,
              }}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-base font-semibold" style={{ color: theme.colors.text }}>
                    {lang === 'bg'
                      ? 'Запазени LIVE излъчвания (последните 3)'
                      : 'Saved LIVE Recordings (Last 3)'}
                  </h2>
                  <p className="text-xs" style={{ color: theme.colors.textSecondary }}>
                    {lang === 'bg'
                      ? 'При запазване на 4-то излъчване, най-старото се изтрива автоматично.'
                      : 'When a 4th broadcast is recorded, the oldest one is automatically deleted.'}
                  </p>
                </div>
                <button
                  type="button"
                  disabled={recordingsLoading}
                  onClick={() =>
                    void loadRecordings(selectedSession?.stream_path || 'modabox-live')
                  }
                  className="inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-semibold transition hover:opacity-80 disabled:opacity-50"
                  style={{ borderColor: theme.colors.border, color: theme.colors.text }}
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${recordingsLoading ? 'animate-spin' : ''}`} />
                  {lang === 'bg' ? 'Обнови' : 'Refresh'}
                </button>
              </div>

              {recordingsWarning && (
                <div className="rounded-xl border border-amber-300 bg-amber-50 p-3 text-xs text-amber-900">
                  {recordingsWarning}
                </div>
              )}

              {selectedRecording ? (
                <div className="space-y-3">
                  <div className="overflow-hidden rounded-2xl bg-neutral-950">
                    <video
                      key={selectedRecording.streamUrl}
                      src={selectedRecording.streamUrl}
                      controls
                      playsInline
                      preload="metadata"
                      className="max-h-[520px] w-full bg-black"
                    />
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                    <div>
                      <p className="font-mono font-semibold" style={{ color: theme.colors.text }}>
                        {selectedRecording.filename}
                      </p>
                      <p style={{ color: theme.colors.textSecondary }}>
                        {new Date(selectedRecording.recordedAt).toLocaleString(
                          lang === 'bg' ? 'bg-BG' : 'en-GB',
                          { dateStyle: 'medium', timeStyle: 'short' }
                        )}{' '}
                        · {formatFileSize(selectedRecording.sizeBytes)}
                      </p>
                    </div>
                    <a
                      href={selectedRecording.downloadUrl}
                      download={selectedRecording.filename}
                      className="inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-semibold text-white transition hover:opacity-90"
                      style={{ backgroundColor: theme.colors.primary }}
                    >
                      <Download className="h-3.5 w-3.5" />
                      {lang === 'bg' ? 'Изтегли MP4' : 'Download MP4'}
                    </a>
                  </div>
                </div>
              ) : (
                <div
                  className="flex aspect-video flex-col items-center justify-center rounded-2xl border border-dashed p-6 text-center"
                  style={{ borderColor: theme.colors.border }}
                >
                  <Film className="mb-2 h-8 w-8 opacity-40" style={{ color: theme.colors.text }} />
                  <p className="text-sm font-medium" style={{ color: theme.colors.text }}>
                    {recordingsLoading
                      ? lang === 'bg'
                        ? 'Зареждане на записи...'
                        : 'Loading recordings...'
                      : lang === 'bg'
                        ? 'Все още няма запазени записи'
                        : 'No recorded streams yet'}
                  </p>
                  <p className="mt-1 max-w-sm text-xs" style={{ color: theme.colors.textSecondary }}>
                    {lang === 'bg'
                      ? 'След като излъчите LIVE на сървъра, записите ще се появят тук автоматично.'
                      : 'Once you broadcast a LIVE stream, the MP4 recordings will appear here automatically.'}
                  </p>
                </div>
              )}
            </div>

            {/* Saved Recordings List */}
            <div
              className="space-y-3 rounded-2xl border p-5 lg:col-span-5"
              style={{
                backgroundColor: theme.colors.surface,
                borderColor: theme.colors.border,
              }}
            >
              <h3 className="text-sm font-semibold" style={{ color: theme.colors.text }}>
                {lang === 'bg'
                  ? `Налични записи (${recordings.length})`
                  : `Available Recordings (${recordings.length})`}
              </h3>

              {recordings.length === 0 ? (
                <p className="text-xs" style={{ color: theme.colors.textSecondary }}>
                  {lang === 'bg'
                    ? 'Няма намерени .mp4 файлове.'
                    : 'No .mp4 recordings found yet.'}
                </p>
              ) : (
                <div className="space-y-2.5">
                  {recordings.map((rec, idx) => {
                    const isSelected = selectedRecording?.filename === rec.filename;
                    return (
                      <div
                        key={rec.filename}
                        className="flex items-center justify-between gap-3 rounded-xl border p-3 transition"
                        style={{
                          backgroundColor: isSelected
                            ? theme.colors.secondary
                            : theme.colors.background,
                          borderColor: isSelected
                            ? theme.colors.primary
                            : theme.colors.border,
                        }}
                      >
                        <button
                          type="button"
                          onClick={() => setSelectedRecording(rec)}
                          className="min-w-0 flex-1 text-left"
                        >
                          <div className="flex items-center gap-2">
                            <span
                              className="rounded px-1.5 py-0.5 text-[10px] font-bold text-white"
                              style={{ backgroundColor: theme.colors.primary }}
                            >
                              #{idx + 1}
                            </span>
                            <span
                              className="truncate font-mono text-xs font-semibold"
                              style={{ color: theme.colors.text }}
                            >
                              {rec.filename}
                            </span>
                          </div>
                          <p
                            className="mt-1 text-[11px]"
                            style={{ color: theme.colors.textSecondary }}
                          >
                            {new Date(rec.recordedAt).toLocaleString(
                              lang === 'bg' ? 'bg-BG' : 'en-GB',
                              { dateStyle: 'medium', timeStyle: 'short' }
                            )}{' '}
                            · <strong>{formatFileSize(rec.sizeBytes)}</strong>
                          </p>
                        </button>

                        <div className="flex shrink-0 items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => setSelectedRecording(rec)}
                            className="rounded-lg border px-2.5 py-1.5 text-xs font-semibold"
                            style={{
                              borderColor: theme.colors.border,
                              color: theme.colors.text,
                            }}
                          >
                            {lang === 'bg' ? 'Гледай' : 'Play'}
                          </button>
                          <a
                            href={rec.downloadUrl}
                            download={rec.filename}
                            aria-label="Download MP4"
                            className="rounded-lg border p-1.5 hover:opacity-75"
                            style={{
                              borderColor: theme.colors.border,
                              color: theme.colors.text,
                            }}
                          >
                            <Download className="h-3.5 w-3.5" />
                          </a>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </AdminLayout>
  );
}
