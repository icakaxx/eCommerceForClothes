import 'server-only';

import { supabaseAdmin } from '@/lib/supabase/admin';
import { hasPhysicalAcceptanceEvidence, inferFirstAcceptanceAt } from '@/lib/sms/accepted-detection';
import type { TrackingEventRow } from '@/lib/econt/forward-dwell';
import { businessDwellDaysSince, sofiaLocalTime } from '@/lib/sms/business-calendar';
import { getSmsSettings, isTemplateEnabled } from '@/lib/sms/settings';
import { ensureActiveRecipientCycle } from '@/lib/sms/recipient-cycle';
import { loadShipmentSmsContext, renderSmsForEvent } from '@/lib/sms/shipment-context';
import { buildDedupKey, enqueueSmsMessage } from '@/lib/sms/outbox';
import type { SmsEventType } from '@/lib/sms/config';
import { dwellMilestoneForBusinessDay } from '@/lib/sms/dwell-milestone';
import {
  isAfterActivation,
  scheduleForDwellReminder,
  scheduleForImmediateMilestone,
} from '@/lib/sms/scheduling';
import { isAutomaticSmsPipelineActive, resolveProductionPhone } from '@/lib/sms/pipeline';

const TERMINAL = new Set(['delivered', 'returned', 'cancelled']);

async function loadEvents(shipmentId: string): Promise<TrackingEventRow[]> {
  const { data } = await supabaseAdmin
    .from('econt_tracking_events')
    .select('event_time, event_type, description, office, original_payload')
    .eq('shipment_id', shipmentId)
    .order('event_time', { ascending: true });
  return (data ?? []) as TrackingEventRow[];
}

async function tryEnqueue(params: {
  cycleId: string;
  event: SmsEventType;
  shipmentId: string;
  settings: Awaited<ReturnType<typeof getSmsSettings>>;
  scheduledAt: Date;
}): Promise<void> {
  const { cycleId, event, shipmentId, settings, scheduledAt } = params;
  if (!isTemplateEnabled(settings, event)) return;

  const ctx = await loadShipmentSmsContext(shipmentId);
  if (!ctx) return;

  const phone = resolveProductionPhone(ctx.phoneE164, settings);
  if (!phone) return;

  const { body, templateType, version } = await renderSmsForEvent(event, ctx);
  const dedup = buildDedupKey(cycleId, event);
  const mode =
    settings.test_mode || process.env.SMS_TEST_MODE !== 'false' ? 'test' : 'production';

  await enqueueSmsMessage({
    dedupKey: dedup,
    recipientCycleId: cycleId,
    shipmentId,
    orderId: ctx.orderId,
    shipmentNumber: ctx.shipmentNumber,
    eventType: event,
    mode,
    phoneE164: phone,
    renderedBody: body,
    templateType,
    templateVersion: version,
    contextSnapshot: { event, office: ctx.officeName },
    scheduledAt: scheduledAt.toISOString(),
  });
}

export async function evaluateSmsEligibilityForShipment(
  shipmentId: string,
  now = new Date()
): Promise<void> {
  const settings = await getSmsSettings();
  if (!isAutomaticSmsPipelineActive(settings)) return;

  const cycleId = await ensureActiveRecipientCycle(shipmentId);
  if (!cycleId) return;

  const { data: cycle } = await supabaseAdmin
    .from('sms_recipient_cycles')
    .select('reminders_paused_until, status')
    .eq('id', cycleId)
    .single();
  if (!cycle || cycle.status !== 'active') return;
  if (cycle.reminders_paused_until && new Date(cycle.reminders_paused_until) > now) return;

  const ctx = await loadShipmentSmsContext(shipmentId);
  if (!ctx) return;
  if (ctx.normalized && TERMINAL.has(ctx.normalized)) return;

  const events = await loadEvents(shipmentId);
  const acceptanceAt = inferFirstAcceptanceAt(events);
  const watermark = settings.activation_watermark;

  if (
    hasPhysicalAcceptanceEvidence({
      normalized: ctx.normalized,
      events,
      acceptedAtIso: acceptanceAt,
    }) &&
    isAfterActivation(acceptanceAt, watermark)
  ) {
    const when = scheduleForImmediateMilestone(
      now,
      settings.send_window_start,
      settings.send_window_end
    );
    await tryEnqueue({ cycleId, event: 'accepted', shipmentId, settings, scheduledAt: when });
  }

  if (
    ctx.isOfficeDelivery &&
    ctx.normalized === 'in_office' &&
    ctx.officeDwellStartedAt &&
    isAfterActivation(ctx.officeDwellStartedAt, watermark)
  ) {
    const when = scheduleForImmediateMilestone(
      now,
      settings.send_window_start,
      settings.send_window_end
    );
    await tryEnqueue({ cycleId, event: 'arrived_office', shipmentId, settings, scheduledAt: when });

    const local = sofiaLocalTime(now);
    if (local.dayOfWeek !== 0 && !settings.holiday_dates.includes(local.dateKey)) {
      const dwell = businessDwellDaysSince(
        ctx.officeDwellStartedAt,
        now,
        settings.holiday_dates
      );
      const milestone = dwellMilestoneForBusinessDay(dwell);
      if (milestone) {
        const whenDwell = scheduleForDwellReminder(
          now,
          settings.reminder_time,
          settings.send_window_start,
          settings.send_window_end
        );
        await tryEnqueue({
          cycleId,
          event: milestone,
          shipmentId,
          settings,
          scheduledAt: whenDwell,
        });
      }
    }
  }
}

const ACTIVE_STATUSES = [
  'prepared',
  'accepted',
  'in_transit',
  'in_office',
  'out_for_delivery',
  'returning',
] as const;

/** Bounded eligibility scan (in_office first). Avoids full-table scans that time out on Vercel. */
export async function runSmsEligibilityScan(maxShipments = 50, now = new Date()): Promise<number> {
  const ids: string[] = [];
  const seen = new Set<string>();

  const pushIds = (rows: Array<{ id: string }> | null | undefined) => {
    for (const row of rows ?? []) {
      const id = String(row.id);
      if (seen.has(id)) continue;
      seen.add(id);
      ids.push(id);
      if (ids.length >= maxShipments) return;
    }
  };

  const { data: inOffice } = await supabaseAdmin
    .from('econt_shipments')
    .select('id')
    .eq('normalized_delivery_status', 'in_office')
    .not('shipment_number', 'is', null)
    .order('office_dwell_started_at', { ascending: false, nullsFirst: false });
  pushIds(inOffice as Array<{ id: string }> | null);

  if (ids.length < maxShipments) {
    const since = new Date(now);
    since.setDate(since.getDate() - 14);
    const { data: recent } = await supabaseAdmin
      .from('econt_shipments')
      .select('id')
      .in('normalized_delivery_status', [...ACTIVE_STATUSES])
      .neq('normalized_delivery_status', 'in_office')
      .not('shipment_number', 'is', null)
      .gte('last_sync_at', since.toISOString())
      .order('last_sync_at', { ascending: false })
      .limit(maxShipments - ids.length);
    pushIds(recent as Array<{ id: string }> | null);
  }

  let processed = 0;
  for (const id of ids.slice(0, maxShipments)) {
    try {
      await evaluateSmsEligibilityForShipment(id, now);
      processed += 1;
    } catch {
      /* per-shipment */
    }
  }
  return processed;
}

/** @deprecated Prefer runSmsEligibilityScan — iterates every AWB row in DB. */
export async function iterateActiveShipmentIds(
  handler: (shipmentId: string) => Promise<void>
): Promise<number> {
  const pageSize = 150;
  let page = 0;
  let processed = 0;

  while (true) {
    const from = page * pageSize;
    const to = from + pageSize - 1;
    const { data, error } = await supabaseAdmin
      .from('econt_shipments')
      .select('id, normalized_delivery_status')
      .not('shipment_number', 'is', null)
      .range(from, to);
    if (error) throw error;
    if (!data?.length) break;

    for (const row of data) {
      const norm = String(row.normalized_delivery_status ?? '');
      if (TERMINAL.has(norm)) continue;
      await handler(row.id);
      processed += 1;
    }

    if (data.length < pageSize) break;
    page += 1;
  }

  return processed;
}