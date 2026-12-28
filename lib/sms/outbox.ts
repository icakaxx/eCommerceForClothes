import 'server-only';

import { randomUUID } from 'crypto';
import { supabaseAdmin } from '@/lib/supabase/admin';
import { estimateSmsSegments } from '@/lib/sms/segments';
import { smsGatewayConfig } from '@/lib/sms/config';
import type { SmsEventType } from '@/lib/sms/config';

export function buildDedupKey(cycleId: string, eventType: SmsEventType): string {
  return `${cycleId}:${eventType}`;
}

export async function enqueueSmsMessage(params: {
  dedupKey: string;
  recipientCycleId: string | null;
  shipmentId: string | null;
  orderId: string | null;
  shipmentNumber: string | null;
  eventType: SmsEventType;
  mode: 'production' | 'test' | 'report';
  phoneE164: string;
  renderedBody: string;
  templateType: string;
  templateVersion: number;
  contextSnapshot: Record<string, unknown>;
  scheduledAt?: string;
  expiryAt?: string | null;
}): Promise<{ id: string | null; duplicate: boolean }> {
  const cfg = smsGatewayConfig();
  const segments = estimateSmsSegments(params.renderedBody);
  const insert = {
    dedup_key: params.dedupKey,
    recipient_cycle_id: params.recipientCycleId,
    econt_shipment_id: params.shipmentId,
    order_id: params.orderId,
    shipment_number: params.shipmentNumber,
    event_type: params.eventType,
    mode: params.mode,
    phone_e164: params.phoneE164,
    rendered_body: params.renderedBody,
    template_type: params.templateType,
    template_version: params.templateVersion,
    context_snapshot: params.contextSnapshot,
    status: 'queued',
    estimated_segments: segments,
    configured_sim_number: cfg.simNumber,
    scheduled_at: params.scheduledAt ?? new Date().toISOString(),
    expiry_at: params.expiryAt ?? null,
    gateway_message_id: randomUUID(),
  };

  const { data, error } = await supabaseAdmin
    .from('sms_messages')
    .insert(insert)
    .select('id')
    .single();

  if (error) {
    if (error.code === '23505') return { id: null, duplicate: true };
    throw error;
  }
  return { id: data.id, duplicate: false };
}

export async function claimDueMessages(limit = 20): Promise<Array<Record<string, unknown>>> {
  const now = new Date().toISOString();
  const { data: due } = await supabaseAdmin
    .from('sms_messages')
    .select('*')
    .eq('status', 'queued')
    .lte('scheduled_at', now)
    .order('scheduled_at', { ascending: true })
    .limit(limit);

  const claimed: Array<Record<string, unknown>> = [];
  for (const row of due ?? []) {
    const { data: updated } = await supabaseAdmin
      .from('sms_messages')
      .update({ status: 'claimed', updated_at: new Date().toISOString() })
      .eq('id', row.id)
      .eq('status', 'queued')
      .select('*')
      .maybeSingle();
    if (updated) claimed.push(updated);
  }
  return claimed;
}