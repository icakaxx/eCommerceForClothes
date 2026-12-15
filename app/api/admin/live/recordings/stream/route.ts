export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

import fs from 'fs';
import path from 'path';
import { NextRequest, NextResponse } from 'next/server';
import {
  getLocalRecordingsDir,
  getRecordingsAccessToken,
  getRemoteRecordingsBaseUrl,
  isValidRecordingFilename,
  verifyRecordingAccess,
} from '@/lib/live/recordings';
import { sanitizeStreamPath } from '@/lib/live/streaming-provider';
import { logger } from '@/lib/logger';

// Cap each Range response chunk to 2 MB so large MP4 recordings stream & scrub smoothly
// through Vercel serverless functions without hitting payload limits.
const MAX_RANGE_CHUNK_BYTES = 2 * 1024 * 1024;

function parseRangeHeader(
  rangeHeader: string | null,
  totalSize?: number
): { start: number; end: number } | null {
  if (!rangeHeader) return null;
  const match = /^bytes=(\d+)-(\d*)$/.exec(rangeHeader.trim());
  if (!match) return null;

  const start = Number(match[1]);
  const requestedEnd = match[2] ? Number(match[2]) : start + MAX_RANGE_CHUNK_BYTES - 1;
  if (!Number.isFinite(start) || !Number.isFinite(requestedEnd) || start < 0) {
    return null;
  }

  let end = Math.min(requestedEnd, start + MAX_RANGE_CHUNK_BYTES - 1);
  if (typeof totalSize === 'number' && totalSize > 0) {
    end = Math.min(end, totalSize - 1);
  }
  if (end < start) return null;
  return { start, end };
}

export async function GET(request: NextRequest) {
  try {
    const { searchParams } = new URL(request.url);
    const streamPath = sanitizeStreamPath(searchParams.get('path') || 'modabox-live');
    const filename = searchParams.get('file') || '';
    const exp = searchParams.get('exp');
    const sig = searchParams.get('sig');
    const isDownload = searchParams.get('download') === '1';

    if (!isValidRecordingFilename(filename)) {
      return NextResponse.json({ error: 'Invalid filename' }, { status: 400 });
    }

    if (!verifyRecordingAccess(streamPath, filename, exp, sig)) {
      return NextResponse.json({ error: 'Unauthorized or expired link' }, { status: 401 });
    }

    const remoteBase = getRemoteRecordingsBaseUrl();
    const rangeHeader = request.headers.get('range');

    // 1. Proxy from VPS Caddy with server-only X-Recordings-Token
    if (remoteBase) {
      const token = getRecordingsAccessToken();
      if (!token) {
        return NextResponse.json({ error: 'Recordings token not configured' }, { status: 500 });
      }

      const upstreamUrl = `${remoteBase}/recordings/${encodeURIComponent(streamPath)}/${encodeURIComponent(filename)}`;
      const upstreamHeaders: Record<string, string> = {
        'X-Recordings-Token': token,
      };

      if (rangeHeader) {
        const parsed = parseRangeHeader(rangeHeader);
        upstreamHeaders.Range = parsed
          ? `bytes=${parsed.start}-${parsed.end}`
          : `bytes=0-${MAX_RANGE_CHUNK_BYTES - 1}`;
      } else if (!isDownload) {
        // Default video element initial fetch to first 2 MB range so browser switches to 206 streaming immediately
        upstreamHeaders.Range = `bytes=0-${MAX_RANGE_CHUNK_BYTES - 1}`;
      }

      const upstreamRes = await fetch(upstreamUrl, {
        headers: upstreamHeaders,
        cache: 'no-store',
      });

      if (!upstreamRes.ok && upstreamRes.status !== 206) {
        return NextResponse.json(
          { error: `Upstream recording error (${upstreamRes.status})` },
          { status: upstreamRes.status }
        );
      }

      const resHeaders = new Headers();
      resHeaders.set('Content-Type', upstreamRes.headers.get('content-type') || 'video/mp4');
      resHeaders.set('Accept-Ranges', 'bytes');
      resHeaders.set('Cache-Control', 'private, max-age=300');

      const contentLength = upstreamRes.headers.get('content-length');
      if (contentLength) resHeaders.set('Content-Length', contentLength);
      const contentRange = upstreamRes.headers.get('content-range');
      if (contentRange) resHeaders.set('Content-Range', contentRange);

      if (isDownload) {
        resHeaders.set('Content-Disposition', `attachment; filename="${filename}"`);
      }

      return new NextResponse(upstreamRes.body, {
        status: upstreamRes.status,
        headers: resHeaders,
      });
    }

    // 2. Local development fallback
    const filePath = path.join(getLocalRecordingsDir(streamPath), filename);
    if (!fs.existsSync(filePath)) {
      return NextResponse.json({ error: 'Recording not found' }, { status: 404 });
    }

    const stat = fs.statSync(filePath);
    const totalSize = stat.size;
    const parsedRange = parseRangeHeader(rangeHeader, totalSize);

    if (parsedRange) {
      const { start, end } = parsedRange;
      const chunkSize = end - start + 1;
      const stream = fs.createReadStream(filePath, { start, end });
      return new NextResponse(stream as any, {
        status: 206,
        headers: {
          'Content-Type': 'video/mp4',
          'Content-Range': `bytes ${start}-${end}/${totalSize}`,
          'Accept-Ranges': 'bytes',
          'Content-Length': String(chunkSize),
          'Cache-Control': 'private, max-age=300',
        },
      });
    }

    const fullStream = fs.createReadStream(filePath);
    return new NextResponse(fullStream as any, {
      status: 200,
      headers: {
        'Content-Type': 'video/mp4',
        'Accept-Ranges': 'bytes',
        'Content-Length': String(totalSize),
        ...(isDownload ? { 'Content-Disposition': `attachment; filename="${filename}"` } : {}),
      },
    });
  } catch (error) {
    logger.error('GET /api/admin/live/recordings/stream error', error);
    return NextResponse.json({ error: 'Failed to stream recording' }, { status: 500 });
  }
}
