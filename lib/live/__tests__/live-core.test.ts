import { describe, it, expect, vi } from 'vitest';
import {
  MediaMtxProvider,
  sanitizeStreamPath,
} from '@/lib/live/streaming-provider';
import {
  detectChatSpam,
  liveAnalyticsEventSchema,
  liveChatPostSchema,
  sanitizeChatText,
} from '@/lib/live/chat-validation';
import { analyzeLiveChatProfanity } from '@/lib/live/profanity-filter';

vi.mock('server-only', () => ({}));
vi.mock('@/lib/supabase/admin', () => ({ supabaseAdmin: {} }));

describe('MediaMtxProvider & Stream Paths', () => {
  it('sanitizes stream paths into modabox-* format', () => {
    expect(sanitizeStreamPath('live')).toBe('modabox-live');
    expect(sanitizeStreamPath('Modabox Spring Drop!')).toBe('modabox-spring-drop');
    expect(sanitizeStreamPath('')).toBe('modabox-live');
    expect(sanitizeStreamPath('modabox-vip_1')).toBe('modabox-vip-1');
  });

  it('builds production Caddy proxy WebRTC + HLS URLs', () => {
    const provider = new MediaMtxProvider({
      baseUrl: 'https://stream.modabox.eu',
      webrtcBaseUrl: '',
      hlsBaseUrl: '',
      rtmpIngestUrl: 'rtmp://stream.modabox.eu:1935',
      demoHlsUrl: '',
    });

    const urls = provider.buildPlaybackUrls('modabox-live');
    expect(urls.webrtcWhepUrl).toBe('https://stream.modabox.eu/webrtc/modabox-live/whep');
    expect(urls.hlsUrl).toBe('https://stream.modabox.eu/hls/modabox-live/index.m3u8');
    expect(urls.isDemoMode).toBe(false);
    expect(provider.buildRtmpServerUrl()).toBe('rtmp://stream.modabox.eu:1935');
    expect(provider.buildObsStreamKey('modabox-live', 'mbx_secret123')).toBe(
      'modabox-live?token=mbx_secret123'
    );
    expect(provider.buildWhipPublishUrl('modabox-live', 'mbx_secret123')).toBe(
      'https://stream.modabox.eu/webrtc/modabox-live/whip?token=mbx_secret123'
    );
  });

  it('supports split local Docker MediaMTX ports', () => {
    const provider = new MediaMtxProvider({
      baseUrl: '',
      webrtcBaseUrl: 'http://localhost:8889',
      hlsBaseUrl: 'http://localhost:8888',
      rtmpIngestUrl: 'rtmp://localhost:1935',
      demoHlsUrl: '',
    });

    const urls = provider.buildPlaybackUrls('modabox-test');
    expect(urls.webrtcWhepUrl).toBe('http://localhost:8889/modabox-test/whep');
    expect(urls.hlsUrl).toBe('http://localhost:8888/modabox-test/index.m3u8');
    expect(provider.buildWhipPublishUrl('modabox-test', 'mbx_local')).toBe(
      'http://localhost:8889/modabox-test/whip?token=mbx_local'
    );
  });

  it('honors per-session demo/custom HLS override without requiring VPS', () => {
    const provider = new MediaMtxProvider({
      baseUrl: 'https://stream.modabox.eu',
      webrtcBaseUrl: '',
      hlsBaseUrl: '',
      demoHlsUrl: '',
    });

    const urls = provider.buildPlaybackUrls('modabox-live', {
      customHlsUrl: 'https://test-streams.mux.dev/x36xhzz/x36xhzz.m3u8',
      orientation: 'portrait',
    });

    expect(urls.webrtcWhepUrl).toBeNull();
    expect(urls.hlsUrl).toBe('https://test-streams.mux.dev/x36xhzz/x36xhzz.m3u8');
    expect(urls.isDemoMode).toBe(true);
    expect(urls.orientation).toBe('portrait');
  });
});

describe('Live Chat Validation & Anti-Spam', () => {
  it('sanitizes control characters and collapses whitespace', () => {
    expect(sanitizeChatText('  Здравейте!\n\tКакъв   размер?  ')).toBe(
      'Здравейте! Какъв размер?'
    );
  });

  it('validates clean customer chat payloads and rejects oversized messages', () => {
    const ok = liveChatPostSchema.safeParse({
      sessionId: '11111111-1111-4111-8111-111111111111',
      viewerKey: 'v_abcdef1234',
      displayName: 'Мария',
      message: 'Има ли размер M?',
    });
    expect(ok.success).toBe(true);

    const tooLong = liveChatPostSchema.safeParse({
      sessionId: '11111111-1111-4111-8111-111111111111',
      viewerKey: 'v_abcdef1234',
      displayName: 'Мария',
      message: 'a'.repeat(301),
    });
    expect(tooLong.success).toBe(false);
  });

  it('blocks external links and character floods for viewers but allows host links', () => {
    expect(detectChatSpam('Check https://spam.com now', false)).not.toBeNull();
    expect(detectChatSpam('виж www.example.bg', false)).not.toBeNull();
    expect(detectChatSpam('ела на site.bg или t.me/abc', false)).not.toBeNull();
    expect(detectChatSpam('bit.ly/free-stuff', false)).not.toBeNull();
    expect(detectChatSpam('modabox[dot]eu', false)).not.toBeNull();
    expect(detectChatSpam('aaaaaaaaaaaa', false)).not.toBeNull();
    expect(detectChatSpam('Страхотно яке, искам L за 29.90€ и обувки 38.5!', false)).toBeNull();
    expect(detectChatSpam('Поръчайте на https://modabox.eu/live', true)).toBeNull();
  });

  it('validates live funnel analytics events', () => {
    const parsed = liveAnalyticsEventSchema.safeParse({
      sessionId: '11111111-1111-4111-8111-111111111111',
      viewerId: 'v_abcdef1234',
      eventType: 'add_to_cart',
      productId: '22222222-2222-4222-8222-222222222222',
      utmSource: 'tiktok',
      utmCampaign: 'spring-live',
    });
    expect(parsed.success).toBe(true);
  });
});

describe('Stream Credentials Cryptography', () => {
  it('encrypts, decrypts, hashes, and timing-safe compares stream keys', async () => {
    const creds = await import('@/lib/live/stream-credentials');
    const rawKey = creds.generateRawStreamKey();
    expect(rawKey.startsWith('mbx_')).toBe(true);

    const encrypted = creds.encryptStreamKey(rawKey);
    expect(encrypted).not.toContain(rawKey);
    expect(creds.decryptStreamKey(encrypted)).toBe(rawKey);

    const h1 = creds.hashStreamKey(rawKey);
    const h2 = creds.hashStreamKey(rawKey);
    const h3 = creds.hashStreamKey('mbx_wrong');
    expect(creds.timingSafeHashEquals(h1, h2)).toBe(true);
    expect(creds.timingSafeHashEquals(h1, h3)).toBe(false);
  });
});

describe('Bulgarian & Shlyokavitsa Smart Profanity Filter', () => {
  it('blocks exact Bulgarian Cyrillic whole words and stretched/spaced variants', () => {
    expect(analyzeLiveChatProfanity('курва').action).toBe('block');
    expect(analyzeLiveChatProfanity('Ти си путка!').action).toBe('block');
    expect(analyzeLiveChatProfanity('гъз').action).toBe('block');
    expect(analyzeLiveChatProfanity('куууурва').action).toBe('block');
    expect(analyzeLiveChatProfanity('к.у.р.в.а').action).toBe('block');
    expect(analyzeLiveChatProfanity('майната ти').action).toBe('block');
  });

  it('blocks exact shlyokavitsa whole words and numeric/mixed-script evasion', () => {
    expect(analyzeLiveChatProfanity('kurva').action).toBe('block');
    expect(analyzeLiveChatProfanity('kurwa!').action).toBe('block');
    expect(analyzeLiveChatProfanity('putka').action).toBe('block');
    expect(analyzeLiveChatProfanity('gyz').action).toBe('block');
    expect(analyzeLiveChatProfanity('guz').action).toBe('block');
    expect(analyzeLiveChatProfanity('pi4ka').action).toBe('block');
    expect(analyzeLiveChatProfanity('6iban').action).toBe('block');
    expect(analyzeLiveChatProfanity('кurva').action).toBe('block');
  });

  it('flags part-of-word matches for admin review instead of hard-blocking', () => {
    const r1 = analyzeLiveChatProfanity('суперкурва123');
    expect(r1.action).toBe('flag');
    expect(r1.matchedTerms.length).toBeGreaterThan(0);

    const r2 = analyzeLiveChatProfanity('megaputka99');
    expect(r2.action).toBe('flag');
  });

  it('allows legitimate Bulgarian e-commerce words without false positives', () => {
    expect(analyzeLiveChatProfanity('Кога идва куриерът с Еконт?').action).toBe('allow');
    expect(analyzeLiveChatProfanity('Има ли тази куртка в размер M?').action).toBe('allow');
    expect(analyzeLiveChatProfanity('Сигурно ще поръчам онлайн!').action).toBe('allow');
    expect(analyzeLiveChatProfanity('Koga idva kuriera?').action).toBe('allow');
  });

  it('bypasses filter for authenticated host messages', () => {
    expect(analyzeLiveChatProfanity('тест курва', true).action).toBe('allow');
  });
});
