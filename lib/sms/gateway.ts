import 'server-only';

import { randomUUID } from 'crypto';
import {
  isSmsGatewayConfigured,
  smsGatewayConfig,
  smsGatewayMissingEnv,
} from '@/lib/sms/config';

export type GatewayMessageState = 'Pending' | 'Processed' | 'Sent' | 'Delivered' | 'Failed' | string;

function authHeader(username: string, password: string): string {
  const token = Buffer.from(`${username}:${password}`).toString('base64');
  return `Basic ${token}`;
}

function redactPhone(phone: string): string {
  if (phone.length < 6) return '***';
  return `${phone.slice(0, 4)}***${phone.slice(-3)}`;
}

export async function gatewaySendMessage(params: {
  phoneE164: string;
  text: string;
  clientMessageId?: string;
  ttlSeconds?: number;
}): Promise<{ ok: boolean; gatewayId?: string; state?: string; error?: string; raw?: unknown }> {
  const cfg = smsGatewayConfig();
  if (!isSmsGatewayConfigured()) {
    const missing = smsGatewayMissingEnv().join(', ');
    return {
      ok: false,
      error: `SMS gateway not configured (add to .env.local: ${missing}). Restart dev server after saving.`,
    };
  }

  const id = params.clientMessageId ?? randomUUID();
  const url = `${cfg.baseUrl}/messages`;
  const body = {
    id,
    deviceId: cfg.deviceId,
    textMessage: { text: params.text },
    phoneNumbers: [params.phoneE164],
    simNumber: cfg.simNumber,
    withDeliveryReport: true,
    ...(params.ttlSeconds ? { ttl: params.ttlSeconds } : {}),
  };

  const res = await fetch(url, {
    method: 'POST',
    headers: {
      Authorization: authHeader(cfg.username, cfg.password),
      'Content-Type': 'application/json',
      Accept: 'application/json',
    },
    body: JSON.stringify(body),
  });

  const text = await res.text();
  let json: Record<string, unknown> | null = null;
  try {
    json = text ? (JSON.parse(text) as Record<string, unknown>) : null;
  } catch {
    json = null;
  }

  if (!res.ok) {
    console.warn('[sms-gateway] send failed', {
      status: res.status,
      phone: redactPhone(params.phoneE164),
      gatewayId: id,
    });
    return {
      ok: false,
      gatewayId: id,
      error: (json?.message as string) || text || `HTTP ${res.status}`,
      raw: json ?? text,
    };
  }

  const gatewayId = String(json?.id ?? id);
  const state = String(json?.state ?? json?.status ?? 'Pending');
  return { ok: true, gatewayId, state, raw: json };
}

export async function gatewayGetMessage(
  gatewayId: string
): Promise<{ ok: boolean; state?: GatewayMessageState; error?: string; raw?: unknown }> {
  const cfg = smsGatewayConfig();
  if (!cfg.username || !cfg.password) {
    return { ok: false, error: 'SMS gateway not configured' };
  }

  const url = `${cfg.baseUrl}/messages/${encodeURIComponent(gatewayId)}`;
  const res = await fetch(url, {
    headers: {
      Authorization: authHeader(cfg.username, cfg.password),
      Accept: 'application/json',
    },
  });
  const text = await res.text();
  let json: Record<string, unknown> | null = null;
  try {
    json = text ? (JSON.parse(text) as Record<string, unknown>) : null;
  } catch {
    json = null;
  }
  if (!res.ok) {
    return { ok: false, error: text || `HTTP ${res.status}`, raw: json ?? text };
  }
  const state = (json?.state ?? json?.status) as GatewayMessageState | undefined;
  return { ok: true, state, raw: json };
}

export async function gatewayListDevices(): Promise<{
  ok: boolean;
  configuredDeviceFound?: boolean;
  error?: string;
  deviceCount?: number;
}> {
  const cfg = smsGatewayConfig();
  if (!isSmsGatewayConfigured()) {
    return { ok: false, error: 'SMS gateway not configured' };
  }
  const url = `${cfg.baseUrl}/devices`;
  const res = await fetch(url, {
    headers: {
      Authorization: authHeader(cfg.username, cfg.password),
      Accept: 'application/json',
    },
  });
  const text = await res.text();
  let json: unknown = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    json = null;
  }
  if (!res.ok) {
    return { ok: false, error: `HTTP ${res.status}` };
  }
  const devices = Array.isArray(json) ? json : [];
  const found = devices.some((d) => {
    if (!d || typeof d !== 'object') return false;
    const id = String((d as { id?: string }).id ?? '');
    return id === cfg.deviceId;
  });
  return { ok: true, configuredDeviceFound: found, deviceCount: devices.length };
}