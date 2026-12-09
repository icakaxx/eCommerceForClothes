import 'server-only';

import crypto from 'crypto';
import { supabaseAdmin } from '@/lib/supabase/admin';
import { getStreamingProvider, sanitizeStreamPath } from './streaming-provider';
import type { LiveStreamIngestConfig } from './types';

function getEncryptionKeyBuffer(): Buffer {
  const secret =
    process.env.LIVE_CREDENTIAL_ENCRYPTION_KEY ||
    process.env.SUPABASE_SERVICE_ROLE_KEY ||
    'modabox-live-dev-fallback-key';
  return crypto.createHash('sha256').update(secret).digest();
}

export function generateRawStreamKey(): string {
  return `mbx_${crypto.randomBytes(24).toString('hex')}`;
}

export function hashStreamKey(rawKey: string): string {
  return crypto.createHash('sha256').update(rawKey.trim()).digest('hex');
}

export function encryptStreamKey(rawKey: string): string {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', getEncryptionKeyBuffer(), iv);
  const encrypted = Buffer.concat([cipher.update(rawKey, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${iv.toString('hex')}:${tag.toString('hex')}:${encrypted.toString('hex')}`;
}

export function decryptStreamKey(payload: string): string {
  const parts = payload.split(':');
  if (parts.length !== 3) {
    throw new Error('Invalid encrypted stream key format');
  }
  const [ivHex, tagHex, dataHex] = parts;
  const decipher = crypto.createDecipheriv(
    'aes-256-gcm',
    getEncryptionKeyBuffer(),
    Buffer.from(ivHex, 'hex')
  );
  decipher.setAuthTag(Buffer.from(tagHex, 'hex'));
  const decrypted = Buffer.concat([
    decipher.update(Buffer.from(dataHex, 'hex')),
    decipher.final(),
  ]);
  return decrypted.toString('utf8');
}

export function timingSafeHashEquals(hashA: string, hashB: string): boolean {
  const bufA = Buffer.from(hashA, 'utf8');
  const bufB = Buffer.from(hashB, 'utf8');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

const RECOMMENDED_OBS_SETTINGS = {
  resolution: '1280x720 (720p)',
  fps: 30,
  videoBitrateKbps: 2500,
  audioBitrateKbps: 128,
  keyframeIntervalSec: 2,
  bFrames: 0,
};

export async function getOrCreateStreamCredential(
  streamPathInput: string,
  adminUserId?: string
): Promise<LiveStreamIngestConfig> {
  const streamPath = sanitizeStreamPath(streamPathInput);
  const provider = getStreamingProvider();

  const { data: existing } = await supabaseAdmin
    .from('live_stream_credentials')
    .select('id, stream_path, key_prefix, encrypted_key, rotated_at, last_published_at')
    .eq('stream_path', streamPath)
    .eq('is_active', true)
    .maybeSingle();

  if (existing?.encrypted_key) {
    try {
      const rawKey = decryptStreamKey(existing.encrypted_key);
      return {
        provider: provider.type,
        streamPath,
        rtmpServerUrl: provider.buildRtmpServerUrl(),
        obsStreamKey: provider.buildObsStreamKey(streamPath, rawKey),
        whipPublishUrl: provider.buildWhipPublishUrl(streamPath, rawKey),
        rawStreamKey: rawKey,
        keyPrefix: existing.key_prefix,
        rotatedAt: existing.rotated_at,
        lastPublishedAt: existing.last_published_at,
        recommendedSettings: RECOMMENDED_OBS_SETTINGS,
      };
    } catch {
      // If encryption key changed across environments, transparently rotate below
    }
  }

  return rotateStreamCredential(streamPath, adminUserId);
}

export async function rotateStreamCredential(
  streamPathInput: string,
  adminUserId?: string
): Promise<LiveStreamIngestConfig> {
  const streamPath = sanitizeStreamPath(streamPathInput);
  const provider = getStreamingProvider();

  const rawKey = generateRawStreamKey();
  const keyHash = hashStreamKey(rawKey);
  const keyPrefix = `${rawKey.slice(0, 10)}...`;
  const encryptedKey = encryptStreamKey(rawKey);
  const nowIso = new Date().toISOString();

  const { data, error } = await supabaseAdmin
    .from('live_stream_credentials')
    .upsert(
      {
        stream_path: streamPath,
        key_hash: keyHash,
        key_prefix: keyPrefix,
        encrypted_key: encryptedKey,
        is_active: true,
        rotated_at: nowIso,
        created_by: adminUserId || null,
      },
      { onConflict: 'stream_path' }
    )
    .select('stream_path, key_prefix, rotated_at, last_published_at')
    .single();

  if (error || !data) {
    throw new Error(`Failed to store stream credential: ${error?.message || 'unknown error'}`);
  }

  return {
    provider: provider.type,
    streamPath,
    rtmpServerUrl: provider.buildRtmpServerUrl(),
    obsStreamKey: provider.buildObsStreamKey(streamPath, rawKey),
    whipPublishUrl: provider.buildWhipPublishUrl(streamPath, rawKey),
    rawStreamKey: rawKey,
    keyPrefix: data.key_prefix,
    rotatedAt: data.rotated_at,
    lastPublishedAt: data.last_published_at,
    recommendedSettings: RECOMMENDED_OBS_SETTINGS,
  };
}

export async function verifyStreamPublishKey(
  streamPathInput: string,
  candidateKey: string
): Promise<boolean> {
  if (!candidateKey || !candidateKey.trim()) return false;

  const streamPath = sanitizeStreamPath(streamPathInput);
  const { data: cred, error } = await supabaseAdmin
    .from('live_stream_credentials')
    .select('id, key_hash, is_active')
    .eq('stream_path', streamPath)
    .eq('is_active', true)
    .maybeSingle();

  if (error || !cred?.key_hash) return false;

  const candidateHash = hashStreamKey(candidateKey);
  const matched = timingSafeHashEquals(cred.key_hash, candidateHash);

  if (matched) {
    await supabaseAdmin
      .from('live_stream_credentials')
      .update({ last_published_at: new Date().toISOString() })
      .eq('id', cred.id);
  }

  return matched;
}
