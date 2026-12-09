export const runtime = 'nodejs';

import { NextRequest, NextResponse } from 'next/server';
import { verifyStreamPublishKey } from '@/lib/live/stream-credentials';
import { sanitizeStreamPath } from '@/lib/live/streaming-provider';
import { logger } from '@/lib/logger';

interface MediaMtxAuthPayload {
  user?: string;
  password?: string;
  ip?: string;
  action?: 'publish' | 'read' | 'playback' | 'api' | 'metrics' | 'pprof';
  path?: string;
  protocol?: string;
  id?: string;
  query?: string;
}

function extractPublishToken(payload: MediaMtxAuthPayload): string {
  // 1. Check query string (OBS Stream Key format: "modabox-live?token=mbx_...")
  if (payload.query) {
    const params = new URLSearchParams(payload.query);
    const token = params.get('token') || params.get('key') || params.get('secret');
    if (token) return token.trim();
  }

  // 2. Check password field (RTMP basic auth fallback)
  if (payload.password && payload.password.trim()) {
    return payload.password.trim();
  }

  return '';
}

/**
 * MediaMTX HTTP authentication webhook.
 * Configured via `authMethod: http` in infrastructure/streaming/mediamtx.yml.
 * - Allows public `read` / `playback` on `modabox-*` paths.
 * - Requires a valid rotated stream key from `live_stream_credentials` for `publish`.
 * - Denies all other actions (`api`, `metrics`, `pprof`).
 */
export async function POST(request: NextRequest) {
  try {
    const webhookSecret = process.env.LIVE_STREAM_AUTH_WEBHOOK_SECRET?.trim();
    if (webhookSecret) {
      const provided =
        request.headers.get('x-webhook-secret') ||
        new URL(request.url).searchParams.get('webhook_secret');
      if (provided !== webhookSecret) {
        logger.warn('MediaMTX stream-auth rejected: invalid webhook secret');
        return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
      }
    }

    const payload = (await request.json().catch(() => ({}))) as MediaMtxAuthPayload;
    const action = payload.action;
    const rawPath = (payload.path || '').replace(/^\/+/, '');

    // Public viewer playback on modabox-* paths
    if (action === 'read' || action === 'playback') {
      if (/^modabox-[a-z0-9-]+$/.test(rawPath)) {
        return new NextResponse(null, { status: 200 });
      }
      return NextResponse.json({ error: 'Forbidden path' }, { status: 403 });
    }

    // Host OBS publish authentication
    if (action === 'publish') {
      if (!rawPath || !/^modabox-[a-z0-9-]+$/.test(rawPath)) {
        logger.warn('Stream publish rejected: invalid path', { path: rawPath });
        return NextResponse.json({ error: 'Invalid stream path' }, { status: 401 });
      }

      const token = extractPublishToken(payload);
      if (!token) {
        logger.warn('Stream publish rejected: missing publish token', { path: rawPath });
        return NextResponse.json({ error: 'Missing stream key' }, { status: 401 });
      }

      const valid = await verifyStreamPublishKey(sanitizeStreamPath(rawPath), token);
      if (!valid) {
        logger.warn('Stream publish rejected: invalid stream key', { path: rawPath });
        return NextResponse.json({ error: 'Invalid stream key' }, { status: 401 });
      }

      logger.info('Stream publish authorized', { path: rawPath, protocol: payload.protocol });
      return new NextResponse(null, { status: 200 });
    }

    return NextResponse.json({ error: 'Action not allowed' }, { status: 403 });
  } catch (error) {
    logger.error('MediaMTX stream-auth error', error);
    return NextResponse.json({ error: 'Authentication failed' }, { status: 401 });
  }
}
