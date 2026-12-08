import type {
  LivePlaybackConfiguration,
  LivePlaybackUrls,
  StreamingProviderType,
} from './types';

export interface StreamingProvider {
  readonly type: StreamingProviderType;
  buildPlaybackUrls(
    streamPath: string,
    config?: LivePlaybackConfiguration | null
  ): LivePlaybackUrls;
  buildRtmpServerUrl(): string;
  buildObsStreamKey(streamPath: string, rawKey: string): string;
  buildWhipPublishUrl(streamPath: string, rawKey: string): string;
}

function trimTrailingSlash(url: string): string {
  return url.replace(/\/+$/, '');
}

export function sanitizeStreamPath(input?: string | null): string {
  const cleaned = (input || 'modabox-live')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9-]/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '');

  if (!cleaned) return 'modabox-live';
  return cleaned.startsWith('modabox-') ? cleaned : `modabox-${cleaned}`;
}

/**
 * Primary MediaMTX provider implementation.
 * Supports:
 * - Production Caddy proxy: https://stream.modabox.eu/webrtc/<path>/whep & /hls/<path>/index.m3u8
 * - Local MediaMTX ports via NEXT_PUBLIC_LIVE_WEBRTC_BASE_URL & NEXT_PUBLIC_LIVE_HLS_BASE_URL
 * - Per-session or env demo/override URLs for immediate testing without a live VPS
 */
export class MediaMtxProvider implements StreamingProvider {
  readonly type: StreamingProviderType = 'mediamtx';

  private readonly baseUrl: string;
  private readonly webrtcBaseUrl: string;
  private readonly hlsBaseUrl: string;
  private readonly rtmpIngestUrl: string;
  private readonly demoHlsUrl: string;

  constructor(options?: {
    baseUrl?: string;
    webrtcBaseUrl?: string;
    hlsBaseUrl?: string;
    rtmpIngestUrl?: string;
    demoHlsUrl?: string;
  }) {
    this.baseUrl = trimTrailingSlash(
      options?.baseUrl ??
        process.env.NEXT_PUBLIC_LIVE_STREAM_BASE_URL ??
        ''
    );
    this.webrtcBaseUrl = trimTrailingSlash(
      options?.webrtcBaseUrl ??
        process.env.NEXT_PUBLIC_LIVE_WEBRTC_BASE_URL ??
        ''
    );
    this.hlsBaseUrl = trimTrailingSlash(
      options?.hlsBaseUrl ??
        process.env.NEXT_PUBLIC_LIVE_HLS_BASE_URL ??
        ''
    );
    this.rtmpIngestUrl = trimTrailingSlash(
      options?.rtmpIngestUrl ??
        process.env.LIVE_RTMP_INGEST_URL ??
        'rtmp://stream.modabox.eu:1935'
    );
    this.demoHlsUrl = (
      options?.demoHlsUrl ??
      process.env.NEXT_PUBLIC_LIVE_DEMO_HLS_URL ??
      ''
    ).trim();
  }

  buildPlaybackUrls(
    streamPath: string,
    config?: LivePlaybackConfiguration | null
  ): LivePlaybackUrls {
    const safePath = sanitizeStreamPath(streamPath);
    const customWebRtc = config?.customWebRtcUrl?.trim() || null;
    const customHls = config?.customHlsUrl?.trim() || null;
    const orientation = config?.orientation === 'portrait' ? 'portrait' : 'landscape';
    const posterUrl = config?.posterUrl?.trim() || null;

    // 1. Explicit per-session custom/demo override takes precedence
    if (customWebRtc || customHls) {
      return {
        provider: this.type,
        streamPath: safePath,
        webrtcWhepUrl: customWebRtc,
        hlsUrl: customHls,
        posterUrl,
        isDemoMode: Boolean(customHls && !customWebRtc),
        orientation,
      };
    }

    // 2. Configured MediaMTX server (either split local ports or Caddy reverse-proxy base URL)
    if (this.webrtcBaseUrl || this.hlsBaseUrl || this.baseUrl) {
      const webrtcWhepUrl = this.webrtcBaseUrl
        ? `${this.webrtcBaseUrl}/${safePath}/whep`
        : this.baseUrl
          ? `${this.baseUrl}/webrtc/${safePath}/whep`
          : null;

      const hlsUrl = this.hlsBaseUrl
        ? `${this.hlsBaseUrl}/${safePath}/index.m3u8`
        : this.baseUrl
          ? `${this.baseUrl}/hls/${safePath}/index.m3u8`
          : null;

      return {
        provider: this.type,
        streamPath: safePath,
        webrtcWhepUrl,
        hlsUrl,
        posterUrl,
        isDemoMode: false,
        orientation,
      };
    }

    // 3. Env demo HLS fallback for testing before VPS provisioning
    if (this.demoHlsUrl) {
      return {
        provider: this.type,
        streamPath: safePath,
        webrtcWhepUrl: null,
        hlsUrl: this.demoHlsUrl,
        posterUrl,
        isDemoMode: true,
        orientation,
      };
    }

    // 4. Default MediaMTX production subdomain endpoints (ready for stream.modabox.eu)
    return {
      provider: this.type,
      streamPath: safePath,
      webrtcWhepUrl: `https://stream.modabox.eu/webrtc/${safePath}/whep`,
      hlsUrl: `https://stream.modabox.eu/hls/${safePath}/index.m3u8`,
      posterUrl,
      isDemoMode: false,
      orientation,
    };
  }

  buildRtmpServerUrl(): string {
    return this.rtmpIngestUrl;
  }

  buildObsStreamKey(streamPath: string, rawKey: string): string {
    const safePath = sanitizeStreamPath(streamPath);
    return `${safePath}?token=${encodeURIComponent(rawKey)}`;
  }

  buildWhipPublishUrl(streamPath: string, rawKey: string): string {
    const safePath = sanitizeStreamPath(streamPath);
    const tokenParam = `token=${encodeURIComponent(rawKey)}`;

    if (this.webrtcBaseUrl) {
      return `${this.webrtcBaseUrl}/${safePath}/whip?${tokenParam}`;
    }
    if (this.baseUrl) {
      return `${this.baseUrl}/webrtc/${safePath}/whip?${tokenParam}`;
    }
    return `https://stream.modabox.eu/webrtc/${safePath}/whip?${tokenParam}`;
  }
}

export function getStreamingProvider(
  overrideType?: StreamingProviderType
): StreamingProvider {
  const type =
    overrideType ||
    (process.env.NEXT_PUBLIC_LIVE_STREAM_PROVIDER as StreamingProviderType) ||
    'mediamtx';

  switch (type) {
    case 'mediamtx':
    default:
      return new MediaMtxProvider();
  }
}
