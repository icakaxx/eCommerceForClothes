import 'server-only';

import { randomUUID } from 'crypto';
import { supabaseAdmin } from '@/lib/supabase/admin';
import { enqueueSmsMessage } from '@/lib/sms/outbox';
import { gatewaySendMessage } from '@/lib/sms/gateway';
import { loadShipmentSmsContext, renderSmsForEvent } from '@/lib/sms/shipment-context';
import { getSmsSettings } from '@/lib/sms/settings';
import { isSmsEnvKillSwitchOff } from '@/lib/sms/pipeline';
import { isInconsistentAmountSms, isLikelyZeroAmountSms } from '@/lib/sms/payment-amounts';
import type { SmsEventType } from '@/lib/sms/config';
import { smsGatewayConfig } from '@/lib/sms/config';
import { isGatewayQueueFull } from '@/lib/sms/gateway-errors';

const RESENDABLE = new Set(['accepted', 'arrived_office', 'dwell_day_1', 'dwell_day_2', 'dwell_day_3']);

/** Stagger queued resends so the phone gateway is not flooded (queue limit on device). */
export const RESEND_QUEUE_SPACING_MS = 45_000;

async function markFailedSuperseded(messageId: string, now: string, note: string) {
  await supabaseAdmin
    .from('sms_messages')
    .update({
      status: 'cancelled',
      provider_error: note,
      updated_at: now,
    })
    .eq('id', messageId)
    .eq('status', 'failed');
}

export async function resendSmsMessageById(
  messageId: string,
  opts?: { delivery?: 'immediate' | 'queue'; scheduleAt?: Date }
): Promise<{
  ok: boolean;
  error?: string;
  newMessageId?: string;
  renderedPreview?: string;
  queued?: boolean;
  queueFull?: boolean;
}> {
  if (isSmsEnvKillSwitchOff()) {
    return { ok: false, error: 'SMS_ENABLED е изключен на сървъра.' };
  }

  const settings = await getSmsSettings();
  if (!settings.master_enabled) {
    return { ok: false, error: 'SMS master_enabled е изключен.' };
  }

  const { data: original, error } = await supabaseAdmin
    .from('sms_messages')
    .select('*')
    .eq('id', messageId)
    .maybeSingle();

  if (error || !original) {
    return { ok: false, error: 'Съобщението не е намерено.' };
  }

  const eventType = String(original.event_type ?? '') as SmsEventType;
  if (!RESENDABLE.has(eventType)) {
    return { ok: false, error: 'Този тип съобщение не се преизпраща оттук.' };
  }

  const shipmentId = original.econt_shipment_id ? String(original.econt_shipment_id) : null;
  if (!shipmentId) {
    return { ok: false, error: 'Липсва връзка с пратка.' };
  }

  const ctx = await loadShipmentSmsContext(shipmentId);
  if (!ctx?.phoneE164) {
    return { ok: false, error: 'Неуспешен контекст или телефон.' };
  }

  const phone = String(original.phone_e164 || ctx.phoneE164);
  const { body, templateType, version } = await renderSmsForEvent(eventType, ctx);

  const dedupKey = `resend:${messageId}:${Date.now()}`;
  const mode = original.mode === 'test' ? 'test' : 'production';

  const delivery = opts?.delivery ?? 'immediate';
  const scheduleAt = opts?.scheduleAt ?? new Date();

  const enq = await enqueueSmsMessage({
    dedupKey,
    recipientCycleId: original.recipient_cycle_id ? String(original.recipient_cycle_id) : null,
    shipmentId,
    orderId: ctx.orderId,
    shipmentNumber: ctx.shipmentNumber,
    eventType,
    mode,
    phoneE164: phone,
    renderedBody: body,
    templateType,
    templateVersion: version,
    contextSnapshot: {
      resendOf: messageId,
      codAmount: ctx.codAmount,
      totalDue: ctx.totalDue,
    },
    scheduledAt: scheduleAt.toISOString(),
  });

  if (!enq.id) {
    return { ok: false, error: 'Дублиран опит за преизпращане.' };
  }

  const now = new Date().toISOString();

  if (delivery === 'queue') {
    await markFailedSuperseded(messageId, now, 'admin_resend_queued');
    return { ok: true, newMessageId: enq.id, renderedPreview: body, queued: true };
  }

  const gatewayId = randomUUID();
  const send = await gatewaySendMessage({
    phoneE164: phone,
    text: body,
    clientMessageId: gatewayId,
    ttlSeconds: 3600,
  });

  const cfg = smsGatewayConfig();
  await supabaseAdmin
    .from('sms_messages')
    .update({
      status: send.ok ? 'submitted' : 'failed',
      provider_error: send.error ?? null,
      gateway_message_id: send.gatewayId ?? gatewayId,
      submitted_at: now,
      sent_at: send.ok ? now : null,
      updated_at: now,
      configured_sim_number: cfg.simNumber,
    })
    .eq('id', enq.id);

  if (send.ok) {
    await supabaseAdmin.from('sms_status_history').insert({
      message_id: enq.id,
      source: 'admin_resend',
      provider_state: send.state ?? 'Pending',
      detail: { resendOf: messageId },
    });
    await markFailedSuperseded(messageId, now, 'admin_resend_superseded');
  }

  const queueFull = !send.ok && isGatewayQueueFull(send.error);
  return send.ok
    ? { ok: true, newMessageId: enq.id, renderedPreview: body }
    : {
        ok: false,
        error: send.error ?? 'Gateway грешка.',
        newMessageId: enq.id,
        renderedPreview: body,
        queueFull,
      };
}

export async function resendZeroAmountMessages(params: {
  limit?: number;
}): Promise<{ ok: boolean; attempted: number; sent: number; failed: number; errors: string[] }> {
  const limit = Math.min(params.limit ?? 50, 100);
  const { data: rows } = await supabaseAdmin
    .from('sms_messages')
    .select('id, rendered_body, event_type, status')
    .in('event_type', ['accepted', 'arrived_office'])
    .in('status', ['sent', 'delivered', 'submitted'])
    .order('created_at', { ascending: false })
    .limit(500);

  const candidates = (rows ?? [])
    .filter((r) => {
      const b = String(r.rendered_body ?? '');
      return isLikelyZeroAmountSms(b) || isInconsistentAmountSms(b);
    })
    .slice(0, limit);

  let sent = 0;
  let failed = 0;
  const errors: string[] = [];

  for (const row of candidates) {
    const result = await resendSmsMessageById(String(row.id));
    if (result.ok) sent += 1;
    else {
      failed += 1;
      errors.push(`${row.id}: ${result.error ?? 'unknown'}`);
    }
  }

  return { ok: true, attempted: candidates.length, sent, failed, errors };
}

export async function listFailedMessagesInWindow(params: { hours?: number; limit?: number }): Promise<{
  hours: number;
  count: number;
  items: Array<{
    id: string;
    eventType: string;
    phone: string;
    shipmentNumber: string | null;
    providerError: string | null;
    createdAt: string;
  }>;
}> {
  const hours = Math.min(Math.max(params.hours ?? 24, 1), 168);
  const limit = Math.min(params.limit ?? 50, 100);
  const since = new Date(Date.now() - hours * 3_600_000).toISOString();

  const { data: rows, count } = await supabaseAdmin
    .from('sms_messages')
    .select('id, event_type, phone_e164, shipment_number, provider_error, created_at', { count: 'exact' })
    .eq('status', 'failed')
    .gte('created_at', since)
    .not('econt_shipment_id', 'is', null)
    .in('event_type', [...RESENDABLE])
    .order('created_at', { ascending: true })
    .limit(limit);

  return {
    hours,
    count: count ?? rows?.length ?? 0,
    items: (rows ?? []).map((r) => ({
      id: String(r.id),
      eventType: String(r.event_type),
      phone: String(r.phone_e164),
      shipmentNumber: r.shipment_number ? String(r.shipment_number) : null,
      providerError: r.provider_error ? String(r.provider_error) : null,
      createdAt: String(r.created_at),
    })),
  };
}

export async function resendFailedMessagesInWindow(params: {
  hours?: number;
  /** If true (default), keep resending until none left or Vercel-safe deadline. */
  processAll?: boolean;
  /** Single batch size when processAll is false. */
  limit?: number;
}): Promise<{
  hours: number;
  found: number;
  attempted: number;
  sent: number;
  queued: number;
  failed: number;
  remaining: number;
  timedOut: boolean;
  queueFull: boolean;
  errors: string[];
  /** AWB / id processed this run (each source row → cancelled, so next run skips them). */
  processedShipments: string[];
  processedMessageIds: string[];
}> {
  const hours = Math.min(Math.max(params.hours ?? 24, 1), 168);
  const processAll = params.processAll !== false;

  const initial = await listFailedMessagesInWindow({ hours, limit: 500 });
  const foundAtStart = initial.count;
  const toProcess = processAll ? initial.items : initial.items.slice(0, Math.min(params.limit ?? 12, 20));

  let attempted = 0;
  let sent = 0;
  let queued = 0;
  let failed = 0;
  const errors: string[] = [];
  const processedShipments: string[] = [];
  const processedMessageIds: string[] = [];
  let queueFull = false;
  const baseSchedule = Date.now();

  for (let i = 0; i < toProcess.length; i++) {
    const row = toProcess[i];
    const scheduleAt = new Date(baseSchedule + i * RESEND_QUEUE_SPACING_MS);
    const result = await resendSmsMessageById(row.id, { delivery: 'queue', scheduleAt });
    attempted += 1;
    if (result.ok && result.queued) {
      queued += 1;
      processedMessageIds.push(row.id);
      processedShipments.push(row.shipmentNumber ?? row.id);
    } else if (result.ok) {
      sent += 1;
      processedMessageIds.push(row.id);
      processedShipments.push(row.shipmentNumber ?? row.id);
    } else {
      failed += 1;
      if (result.queueFull) queueFull = true;
      if (errors.length < 20) errors.push(`${row.shipmentNumber ?? row.id}: ${result.error ?? 'unknown'}`);
    }
  }

  const remaining = (await listFailedMessagesInWindow({ hours, limit: 1 })).count;

  return {
    hours,
    found: foundAtStart,
    attempted,
    sent,
    queued,
    failed,
    remaining,
    timedOut: false,
    queueFull,
    errors,
    processedShipments,
    processedMessageIds,
  };
}