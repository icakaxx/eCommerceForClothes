'use client';

import React, { useEffect, useRef, useState } from 'react';
import {
  Send,
  Pin,
  MessageSquareOff,
  Crown,
  Heart,
  Flame,
  Sparkles,
  ShoppingBag,
  ThumbsUp,
} from 'lucide-react';
import { useTheme } from '@/context/ThemeContext';
import { useAuth } from '@/context/AuthContext';
import { LIVE_CHAT_MAX_LENGTH } from '@/lib/live/chat-validation';
import type { LiveChatMessage } from '@/lib/live/types';

export type ReactionEmoji = 'heart' | 'fire' | 'clap' | 'sparkle' | 'bag';

export interface FloatingReaction {
  id: string;
  emoji: ReactionEmoji;
  xOffset: number;
}

interface LiveChatProps {
  sessionId: string | null;
  viewerKey: string;
  messages: LiveChatMessage[];
  pinnedMessage: LiveChatMessage | null;
  chatEnabled: boolean;
  language?: 'bg' | 'en';
  floatingReactions?: FloatingReaction[];
  onSendReaction?: (emoji: ReactionEmoji) => void;
  onOptimisticMessage?: (msg: LiveChatMessage) => void;
}

const REACTION_BUTTONS: Array<{
  key: ReactionEmoji;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  color: string;
}> = [
  { key: 'heart', label: 'Love', icon: Heart, color: '#e11d48' },
  { key: 'fire', label: 'Fire', icon: Flame, color: '#ea580c' },
  { key: 'sparkle', label: 'Wow', icon: Sparkles, color: '#ca8a04' },
  { key: 'clap', label: 'Like', icon: ThumbsUp, color: '#2563eb' },
  { key: 'bag', label: 'Want', icon: ShoppingBag, color: '#16a34a' },
];

export default function LiveChat({
  sessionId,
  viewerKey,
  messages,
  pinnedMessage,
  chatEnabled,
  language = 'bg',
  floatingReactions = [],
  onSendReaction,
  onOptimisticMessage,
}: LiveChatProps) {
  const { theme } = useTheme();
  const { user, isAuthenticated } = useAuth();

  const [displayName, setDisplayName] = useState('');
  const [nameSaved, setNameSaved] = useState(false);
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const listRef = useRef<HTMLDivElement>(null);
  const stickToBottomRef = useRef(true);

  // Hydrate display name from logged-in account or saved guest nickname
  useEffect(() => {
    if (isAuthenticated && user?.name) {
      setDisplayName(user.name);
      setNameSaved(true);
      return;
    }
    if (typeof window !== 'undefined') {
      const saved = localStorage.getItem('modabox_live_nickname');
      if (saved && saved.trim()) {
        setDisplayName(saved.trim());
        setNameSaved(true);
      }
    }
  }, [isAuthenticated, user?.name]);

  // Auto-scroll when new messages arrive if user hasn't scrolled up
  useEffect(() => {
    const el = listRef.current;
    if (!el || !stickToBottomRef.current) return;
    el.scrollTop = el.scrollHeight;
  }, [messages.length]);

  const handleScroll = () => {
    const el = listRef.current;
    if (!el) return;
    const distanceFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
    stickToBottomRef.current = distanceFromBottom < 80;
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!sessionId || !chatEnabled || sending) return;

    const cleanName = displayName.trim();
    const cleanText = text.trim();

    if (!cleanName) {
      setErrorMsg(language === 'bg' ? 'Моля, въведете име за чата' : 'Please enter your name');
      return;
    }
    if (!cleanText) return;

    if (typeof window !== 'undefined') {
      localStorage.setItem('modabox_live_nickname', cleanName);
      setNameSaved(true);
    }

    setSending(true);
    setErrorMsg(null);
    try {
      const res = await fetch('/api/live/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          sessionId,
          viewerKey,
          userId: isAuthenticated && user?.id ? user.id : null,
          displayName: cleanName,
          message: cleanText,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        setErrorMsg(
          data.error ||
            (language === 'bg' ? 'Неуспешно изпращане на съобщение' : 'Failed to send message')
        );
        return;
      }

      setText('');
      if (data.message) {
        onOptimisticMessage?.(data.message);
      }
      stickToBottomRef.current = true;
    } catch {
      setErrorMsg(language === 'bg' ? 'Мрежова грешка' : 'Network error');
    } finally {
      setSending(false);
    }
  };

  const visibleMessages = messages.filter((m) => !m.is_moderated);

  return (
    <div
      className="relative flex h-[420px] lg:h-[580px] flex-col overflow-hidden rounded-2xl border shadow-sm"
      style={{
        backgroundColor: theme.colors.surface,
        borderColor: theme.colors.border,
      }}
    >
      {/* Chat Header */}
      <div
        className="flex items-center justify-between border-b px-4 py-3"
        style={{ borderColor: theme.colors.border }}
      >
        <h2 className="text-sm font-semibold" style={{ color: theme.colors.text }}>
          {language === 'bg' ? 'Чат на живо' : 'Live Chat'}
        </h2>
        <span className="text-[11px]" style={{ color: theme.colors.textSecondary }}>
          {visibleMessages.length}{' '}
          {language === 'bg' ? 'коментара' : 'comments'}
        </span>
      </div>

      {/* Pinned Comment Banner */}
      {pinnedMessage && !pinnedMessage.is_moderated && (
        <div
          className="flex items-start gap-2 border-b px-3.5 py-2.5 text-xs"
          style={{
            backgroundColor: theme.colors.secondary,
            borderColor: theme.colors.border,
          }}
        >
          <Pin
            className="mt-0.5 h-3.5 w-3.5 shrink-0"
            style={{ color: theme.colors.primary }}
          />
          <div className="min-w-0 flex-1">
            <span className="font-semibold" style={{ color: theme.colors.text }}>
              {pinnedMessage.display_name}:{' '}
            </span>
            <span style={{ color: theme.colors.text }}>{pinnedMessage.message}</span>
          </div>
        </div>
      )}

      {/* Messages Feed */}
      <div
        ref={listRef}
        onScroll={handleScroll}
        className="relative flex-1 space-y-2.5 overflow-y-auto px-3.5 py-3"
      >
        {visibleMessages.length === 0 ? (
          <div className="flex h-full flex-col items-center justify-center text-center px-4">
            <p className="text-xs font-medium" style={{ color: theme.colors.textSecondary }}>
              {language === 'bg'
                ? 'Бъдете първи! Попитайте за размер, материя или доставка.'
                : 'Be the first to say hello! Ask about sizing, fabric, or delivery.'}
            </p>
          </div>
        ) : (
          visibleMessages.map((msg) => (
            <div
              key={msg.id}
              className={`rounded-xl px-3 py-2 text-xs leading-relaxed ${
                msg.is_host ? 'border' : ''
              }`}
              style={{
                backgroundColor: msg.is_host
                  ? theme.colors.secondary
                  : theme.colors.background,
                borderColor: msg.is_host ? theme.colors.primary : 'transparent',
              }}
            >
              <div className="flex items-center gap-1.5">
                {msg.is_host && (
                  <span
                    className="inline-flex items-center gap-0.5 rounded px-1.5 py-0.5 text-[10px] font-bold uppercase text-white"
                    style={{ backgroundColor: theme.colors.primary }}
                  >
                    <Crown className="h-2.5 w-2.5" />
                    {language === 'bg' ? 'Водещ' : 'Host'}
                  </span>
                )}
                <span
                  className="font-semibold"
                  style={{ color: theme.colors.text }}
                >
                  {msg.display_name}
                </span>
                <span
                  className="ml-auto text-[10px]"
                  style={{ color: theme.colors.textSecondary }}
                >
                  {new Date(msg.created_at).toLocaleTimeString(
                    language === 'bg' ? 'bg-BG' : 'en-GB',
                    { hour: '2-digit', minute: '2-digit' }
                  )}
                </span>
              </div>
              <p
                className="mt-0.5 break-words"
                style={{ color: theme.colors.text }}
              >
                {msg.message}
              </p>
            </div>
          ))
        )}

        {/* Floating Ephemeral Reactions Overlay */}
        {floatingReactions.length > 0 && (
          <div className="pointer-events-none sticky bottom-2 flex justify-end overflow-visible">
            <div className="relative h-24 w-20">
              {floatingReactions.map((r) => {
                const def = REACTION_BUTTONS.find((b) => b.key === r.emoji);
                if (!def) return null;
                const Icon = def.icon;
                return (
                  <div
                    key={r.id}
                    className="absolute bottom-0 animate-bounce"
                    style={{
                      right: `${r.xOffset}px`,
                      color: def.color,
                    }}
                  >
                    <div className="rounded-full bg-white/90 p-1.5 shadow-md">
                      <Icon className="h-4 w-4" />
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </div>

      {/* Reactions Bar */}
      {onSendReaction && sessionId && (
        <div
          className="flex items-center justify-between border-t px-3 py-2"
          style={{ borderColor: theme.colors.border }}
        >
          <span
            className="text-[11px]"
            style={{ color: theme.colors.textSecondary }}
          >
            {language === 'bg' ? 'Реагирайте:' : 'React:'}
          </span>
          <div className="flex items-center gap-1.5">
            {REACTION_BUTTONS.map((btn) => {
              const Icon = btn.icon;
              return (
                <button
                  key={btn.key}
                  type="button"
                  onClick={() => onSendReaction(btn.key)}
                  aria-label={btn.label}
                  className="flex h-8 w-8 items-center justify-center rounded-full border transition hover:scale-110 active:scale-95"
                  style={{
                    borderColor: theme.colors.border,
                    backgroundColor: theme.colors.background,
                    color: btn.color,
                  }}
                >
                  <Icon className="h-4 w-4" />
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* Comment Input */}
      <div
        className="border-t p-3"
        style={{
          borderColor: theme.colors.border,
          backgroundColor: theme.colors.surface,
        }}
      >
        {!sessionId ? (
          <p className="text-center text-xs" style={{ color: theme.colors.textSecondary }}>
            {language === 'bg'
              ? 'Чатът ще се активира при стартиране на излъчването.'
              : 'Chat activates when a broadcast session is scheduled or live.'}
          </p>
        ) : !chatEnabled ? (
          <div
            className="flex items-center justify-center gap-2 rounded-xl py-2.5 text-xs"
            style={{
              backgroundColor: theme.colors.secondary,
              color: theme.colors.textSecondary,
            }}
          >
            <MessageSquareOff className="h-4 w-4" />
            {language === 'bg'
              ? 'Чатът е временно спрян от водещия'
              : 'Chat is temporarily paused by the host'}
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-2">
            {!nameSaved && (
              <input
                type="text"
                maxLength={40}
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                placeholder={
                  language === 'bg' ? 'Вашето име за чата...' : 'Your chat display name...'
                }
                className="w-full rounded-xl border px-3 py-2 text-xs focus:outline-none"
                style={{
                  backgroundColor: theme.colors.background,
                  borderColor: theme.colors.border,
                  color: theme.colors.text,
                }}
              />
            )}

            <div className="flex items-center gap-2">
              <input
                type="text"
                maxLength={LIVE_CHAT_MAX_LENGTH}
                value={text}
                onChange={(e) => {
                  setText(e.target.value);
                  if (errorMsg) setErrorMsg(null);
                }}
                placeholder={
                  language === 'bg'
                    ? 'Напишете коментар или въпрос...'
                    : 'Ask a question or comment...'
                }
                className="min-w-0 flex-1 rounded-xl border px-3 py-2.5 text-xs sm:text-sm focus:outline-none"
                style={{
                  backgroundColor: theme.colors.background,
                  borderColor: theme.colors.border,
                  color: theme.colors.text,
                }}
              />
              <button
                type="submit"
                disabled={sending || !text.trim()}
                aria-label="Send message"
                className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-white transition hover:opacity-90 disabled:opacity-50"
                style={{ backgroundColor: theme.colors.primary }}
              >
                <Send className="h-4 w-4" />
              </button>
            </div>

            {nameSaved && !isAuthenticated && (
              <div className="flex items-center justify-between text-[10px]" style={{ color: theme.colors.textSecondary }}>
                <span>
                  {language === 'bg' ? 'Пишете като' : 'Chatting as'}{' '}
                  <strong style={{ color: theme.colors.text }}>{displayName}</strong>
                </span>
                <button
                  type="button"
                  onClick={() => setNameSaved(false)}
                  className="underline hover:opacity-80"
                >
                  {language === 'bg' ? 'Смени име' : 'Change name'}
                </button>
              </div>
            )}

            {errorMsg && <p className="text-[11px] text-red-600">{errorMsg}</p>}
          </form>
        )}
      </div>
    </div>
  );
}
