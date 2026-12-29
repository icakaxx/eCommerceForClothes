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

const RESENDABLE = new Set(['accepted', 'arrived_office', 'dwell_day_1', 'dwell_day_2', 'dwell_day_3']);

export async function resendSmsMessageById(messageId: string): Promise<{
  ok: boolean;
  error?: string;
  newMessageId?: string;
  renderedPreview?: string;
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
  });

  if (!enq.id) {
    return { ok: false, error: 'Дублиран опит за преизпращане.' };
  }

  const gatewayId = randomUUID();
  const send = await gatewaySendMessage({
    phoneE164: phone,
    text: body,
    clientMessageId: gatewayId,
    ttlSeconds: 3600,
  });

  const now = new Date().toISOString();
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
  }

  return send.ok
    ? { ok: true, newMessageId: enq.id, renderedPreview: body }
    : { ok: false, error: send.error ?? 'Gateway грешка.', newMessageId: enq.id, renderedPreview: body };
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