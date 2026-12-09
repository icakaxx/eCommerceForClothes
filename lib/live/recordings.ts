import 'server-only';

import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { sanitizeStreamPath } from './streaming-provider';

export interface LiveRecordingItem {
  filename: string;
  streamPath: string;
  sizeBytes: number;
  recordedAt: string;
  streamUrl: string;
  downloadUrl: string;
  source: 'remote' | 'local';
}

const SAFE_MP4_FILENAME = /^[a-zA-Z0-9._-]+\.mp4$/;

export function isValidRecordingFilename(filename: string): boolean {
  return SAFE_MP4_FILENAME.test(filename) && !filename.includes('..');
}

export function getRecordingsAccessToken(): string {
  return (
    process.env.LIVE_RECORDINGS_ACCESS_TOKEN?.trim() ||
    process.env.LIVE_CREDENTIAL_ENCRYPTION_KEY?.trim() ||
    ''
  );
}

function getSigningSecret(): string {
  return (
    process.env.LIVE_CREDENTIAL_ENCRYPTION_KEY?.trim() ||
    process.env.SUPABASE_SERVICE_ROLE_KEY?.trim() ||
    'modabox-live-recordings-dev-key'
  );
}

export function signRecordingAccess(
  streamPath: string,
  filename: string,
  ttlSeconds = 3600
): { exp: number; sig: string } {
  const safePath = sanitizeStreamPath(streamPath);
  const exp = Math.floor(Date.now() / 1000) + ttlSeconds;
  const payload = `${safePath}:${filename}:${exp}`;
  const sig = crypto
    .createHmac('sha256', getSigningSecret())
    .update(payload)
    .digest('hex');
  return { exp, sig };
}

export function verifyRecordingAccess(
  streamPath: string,
  filename: string,
  expStr: string | null,
  sig: string | null
): boolean {
  if (!expStr || !sig || !isValidRecordingFilename(filename)) return false;
  const exp = Number(expStr);
  if (!Number.isFinite(exp) || exp < Math.floor(Date.now() / 1000)) {
    return false;
  }

  const safePath = sanitizeStreamPath(streamPath);
  const expected = crypto
    .createHmac('sha256', getSigningSecret())
    .update(`${safePath}:${filename}:${exp}`)
    .digest('hex');

  const bufA = Buffer.from(expected, 'utf8');
  const bufB = Buffer.from(sig, 'utf8');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

export function getRemoteRecordingsBaseUrl(): string | null {
  const base = process.env.NEXT_PUBLIC_LIVE_STREAM_BASE_URL?.trim();
  if (!base) return null;
  return base.replace(/\/+$/, '');
}

export function getLocalRecordingsDir(streamPath: string): string {
  const safePath = sanitizeStreamPath(streamPath);
  return path.join(process.cwd(), 'infrastructure', 'streaming', 'recordings', safePath);
}

function buildItem(
  streamPath: string,
  filename: string,
  sizeBytes: number,
  recordedAt: string,
  source: 'remote' | 'local'
): LiveRecordingItem {
  const safePath = sanitizeStreamPath(streamPath);
  const { exp, sig } = signRecordingAccess(safePath, filename);
  const baseQuery = `path=${encodeURIComponent(safePath)}&file=${encodeURIComponent(filename)}&exp=${exp}&sig=${sig}`;
  return {
    filename,
    streamPath: safePath,
    sizeBytes,
    recordedAt,
    streamUrl: `/api/admin/live/recordings/stream?${baseQuery}`,
    downloadUrl: `/api/admin/live/recordings/stream?${baseQuery}&download=1`,
    source,
  };
}

interface CaddyFileEntry {
  name?: string;
  size?: number;
  mod_time?: string;
  is_dir?: boolean;
}

export async function listLiveRecordings(
  streamPathInput: string
): Promise<{
  recordings: LiveRecordingItem[];
  source: 'remote' | 'local' | 'unconfigured';
  error?: string;
}> {
  const safePath = sanitizeStreamPath(streamPathInput);
  const remoteBase = getRemoteRecordingsBaseUrl();
  const token = getRecordingsAccessToken();

  // 1. Production VPS Caddy protected recordings directory (JSON browse)
  if (remoteBase) {
    if (!token) {
      return {
        recordings: [],
        source: 'unconfigured',
        error: 'Missing LIVE_RECORDINGS_ACCESS_TOKEN / LIVE_CREDENTIAL_ENCRYPTION_KEY',
      };
    }

    const url = `${remoteBase}/recordings/${encodeURIComponent(safePath)}/`;
    try {
      const res = await fetch(url, {
        headers: {
          Accept: 'application/json',
          'X-Recordings-Token': token,
        },
        cache: 'no-store',
      });

      // 404 simply means no broadcast has been recorded yet for this path
      if (res.status === 404) {
        return { recordings: [], source: 'remote' };
      }

      if (res.status === 401 || res.status === 403) {
        return {
          recordings: [],
          source: 'remote',
          error: 'VPS recordings token mismatch (check RECORDINGS_ACCESS_TOKEN on VPS)',
        };
      }

      if (!res.ok) {
        return {
          recordings: [],
          source: 'remote',
          error: `Recordings server returned HTTP ${res.status}`,
        };
      }

      const entries = (await res.json().catch(() => [])) as CaddyFileEntry[];
      const mp4s = (Array.isArray(entries) ? entries : [])
        .filter((e) => !e.is_dir && e.name && isValidRecordingFilename(e.name))
        .sort(
          (a, b) =>
            new Date(b.mod_time || 0).getTime() - new Date(a.mod_time || 0).getTime()
        )
        .slice(0, 10)
        .map((e) =>
          buildItem(
            safePath,
            e.name!,
            Number(e.size) || 0,
            e.mod_time || new Date().toISOString(),
            'remote'
          )
        );

      return { recordings: mp4s, source: 'remote' };
    } catch {
      return {
        recordings: [],
        source: 'remote',
        error: 'Could not reach VPS recordings endpoint',
      };
    }
  }

  // 2. Local development fallback (reads infrastructure/streaming/recordings/<path>)
  const localDir = getLocalRecordingsDir(safePath);
  try {
    if (!fs.existsSync(localDir)) {
      return { recordings: [], source: 'local' };
    }
    const files = fs
      .readdirSync(localDir)
      .filter((f) => isValidRecordingFilename(f))
      .map((filename) => {
        const stat = fs.statSync(path.join(localDir, filename));
        return { filename, size: stat.size, mtime: stat.mtime.toISOString(), ms: stat.mtimeMs };
      })
      .sort((a, b) => b.ms - a.ms)
      .slice(0, 10)
      .map((f) => buildItem(safePath, f.filename, f.size, f.mtime, 'local'));

    return { recordings: files, source: 'local' };
  } catch {
    return { recordings: [], source: 'local' };
  }
}
