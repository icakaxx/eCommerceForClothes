import 'server-only';

import { supabaseAdmin } from '@/lib/supabase/admin';
import { hasPhysicalAcceptanceEvidence } from '@/lib/sms/accepted-detection';
import type { TrackingEventRow } from '@/lib/econt/forward-dwell';
import {
  businessDwellDaysSince,
  isWithinSendWindow,
  sofiaLocalTime,
} from '@/lib/sms/business-calendar';
import { getSmsSettings, isTemplateEnabled } from '@/lib/sms/settings';
import { SMS_TEST_ALLOWLIST, type SmsEventType } from '@/lib/sms/config';
import { ensureActiveRecipientCycle } from '@/lib/sms/recipient-cycle';
import { loadShipmentSmsContext, renderSmsForEvent } from '@/lib/sms/shipment-context';
import { buildDedupKey, enqueueSmsMessage } from '@/lib/sms/outbox';
import { toE164 } from '@/lib/phone/phone-utils';

const TERMINAL = new Set(['delivered', 'returned', 'cancelled']);

function resolveTargetPhone(
  phone: string | null,
  settings: Awaited<ReturnType<typeof getSmsSettings>>
): string | null {
  if (!phone) return null;
  const e164 = toE164(phone);
  if (!e164) return null;
  if (settings.test_mode) {
    return SMS_TEST_ALLOWLIST.includes(e164 as (typeof SMS_TEST_ALLOWLIST)[number]) ? e164 : null;
  }
  return e164;
}

async function loadEvents(shipmentId: string): Promise<TrackingEventRow[]> {
  const { data } = await supabaseAdmin
    .from('econt_tracking_events')
    .select('event_time, event_type, description, office, original_payload')
    .eq('shipment_id', shipmentId)
    .order('event_time', { ascending: true });
  return (data ?? []) as TrackingEventRow[];
}

function dwellReminderBlockedToday(settings: Awaited<ReturnType<typeof getSmsSettings>>): boolean {
  const local = sofiaLocalTime();
  if (local.dayOfWeek === 0) return true;
  return settings.holiday_dates.includes(local.dateKey);
}

async function tryEnqueue(
  cycleId: string,
  event: SmsEventType,
  shipmentId: string,
  settings: Awaited<ReturnType<typeof getSmsSettings>>
): Promise<void> {
  if (!settings.master_enabled && process.env.SMS_ENABLED !== 'true') return;
  if (!isTemplateEnabled(settings, event)) return;
  if (event.startsWith('dwell_') && dwellReminderBlockedToday(settings)) return;

  const ctx = await loadShipmentSmsContext(shipmentId);
  if (!ctx) return;

  const phone = resolveTargetPhone(ctx.phoneE164, settings);
  if (!phone) return;

  const { body, templateType, version } = await renderSmsForEvent(event, ctx);
  const dedup = buildDedupKey(cycleId, event);
  const watermark = settings.activation_watermark ? new Date(settings.activation_watermark) : null;
  if (watermark && ctx.officeDwellStartedAt) {
    if (new Date(ctx.officeDwellStartedAt) < watermark && event !== 'accepted') return;
  }

  if (!isWithinSendWindow(settings.send_window_start, settings.send_window_end)) {
    const scheduled = new Date();
    scheduled.setMinutes(scheduled.getMinutes() + 30);
    await enqueueSmsMessage({
      dedupKey: dedup,
      recipientCycleId: cycleId,
      shipmentId,
      orderId: ctx.orderId,
      shipmentNumber: ctx.shipmentNumber,
      eventType: event,
      mode: settings.test_mode ? 'test' : 'production',
      phoneE164: phone,
      renderedBody: body,
      templateType,
      templateVersion: version,
      contextSnapshot: { event, office: ctx.officeName },
      scheduledAt: scheduled.toISOString(),
    });
    return;
  }

  await enqueueSmsMessage({
    dedupKey: dedup,
    recipientCycleId: cycleId,
    shipmentId,
    orderId: ctx.orderId,
    shipmentNumber: ctx.shipmentNumber,
    eventType: event,
    mode: settings.test_mode ? 'test' : 'production',
    phoneE164: phone,
    renderedBody: body,
    templateType,
    templateVersion: version,
    contextSnapshot: { event, office: ctx.officeName },
  });
}

export async function evaluateSmsEligibilityForShipment(shipmentId: string): Promise<void> {
  const settings = await getSmsSettings();
  if (!settings.master_enabled && process.env.SMS_ENABLED !== 'true') return;

  const cycleId = await ensureActiveRecipientCycle(shipmentId);
  if (!cycleId) return;

  const { data: cycle } = await supabaseAdmin
    .from('sms_recipient_cycles')
    .select('reminders_paused_until, status')
    .eq('id', cycleId)
    .single();
  if (!cycle || cycle.status !== 'active') return;
  if (cycle.reminders_paused_until && new Date(cycle.reminders_paused_until) > new Date()) return;

  const ctx = await loadShipmentSmsContext(shipmentId);
  if (!ctx) return;
  if (ctx.normalized && TERMINAL.has(ctx.normalized)) return;

  const events = await loadEvents(shipmentId);

  if (
    hasPhysicalAcceptanceEvidence({
      normalized: ctx.normalized,
      events,
    })
  ) {
    await tryEnqueue(cycleId, 'accepted', shipmentId, settings);
  }

  if (ctx.isOfficeDelivery && ctx.normalized === 'in_office' && ctx.officeDwellStartedAt) {
    await tryEnqueue(cycleId, 'arrived_office', shipmentId, settings);

    const dwell = businessDwellDaysSince(
      ctx.officeDwellStartedAt,
      new Date(),
      settings.holiday_dates
    );

    if (dwell >= 1) await tryEnqueue(cycleId, 'dwell_day_1', shipmentId, settings);
    if (dwell >= 2) await tryEnqueue(cycleId, 'dwell_day_2', shipmentId, settings);
    if (dwell >= 3) await tryEnqueue(cycleId, 'dwell_day_3', shipmentId, settings);
  }
}