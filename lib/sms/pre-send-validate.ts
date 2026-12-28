import 'server-only';

import { supabaseAdmin } from '@/lib/supabase/admin';
import { syncShipmentsByIds } from '@/lib/econt/shipment-service';
import { businessDwellDaysSince } from '@/lib/sms/business-calendar';
import { dwellMilestoneForBusinessDay } from '@/lib/sms/dwell-milestone';
import { hasPhysicalAcceptanceEvidence, inferFirstAcceptanceAt } from '@/lib/sms/accepted-detection';
import { isAfterActivation } from '@/lib/sms/scheduling';
import { getSmsSettings } from '@/lib/sms/settings';
import { loadShipmentSmsContext, renderSmsForEvent } from '@/lib/sms/shipment-context';
import { resolveProductionPhone } from '@/lib/sms/pipeline';
import type { SmsEventType } from '@/lib/sms/config';
import type { TrackingEventRow } from '@/lib/econt/forward-dwell';
import { toE164 } from '@/lib/phone/phone-utils';

const TERMINAL = new Set(['delivered', 'returned', 'cancelled']);

export type PreSendVerdict =
  | { ok: true; renderedBody: string; phoneE164: string }
  | { ok: false; reason: string; retryAt: string };

function deferMinutes(minutes: number): string {
  return new Date(Date.now() + minutes * 60_000).toISOString();
}

async function loadEvents(shipmentId: string): Promise<TrackingEventRow[]> {
  const { data } = await supabaseAdmin
    .from('econt_tracking_events')
    .select('event_time, event_type, description, office, original_payload')
    .eq('shipment_id', shipmentId)
    .order('event_time', { ascending: true });
  return (data ?? []) as TrackingEventRow[];
}

function milestoneStillValid(params: {
  eventType: SmsEventType;
  normalized: string | null;
  dwell: number;
  events: TrackingEventRow[];
  officeDwellStartedAt: string | null;
  acceptanceAt: string | null;
  watermark: string | null;
}): boolean {
  switch (params.eventType) {
    case 'accepted':
      return (
        hasPhysicalAcceptanceEvidence({
          normalized: params.normalized,
          events: params.events,
          acceptedAtIso: params.acceptanceAt,
        }) && isAfterActivation(params.acceptanceAt, params.watermark)
      );
    case 'arrived_office':
      return (
        params.normalized === 'in_office' &&
        Boolean(params.officeDwellStartedAt) &&
        isAfterActivation(params.officeDwellStartedAt, params.watermark)
      );
    case 'dwell_day_1':
    case 'dwell_day_2':
    case 'dwell_day_3':
      if (params.normalized !== 'in_office' || !params.officeDwellStartedAt) return false;
      return dwellMilestoneForBusinessDay(params.dwell) === params.eventType;
    default:
      return true;
  }
}

export async function refreshShipmentsForMessages(
  shipmentIds: string[]
): Promise<{ ok: boolean; error?: string }> {
  const unique = [...new Set(shipmentIds.filter(Boolean))];
  if (!unique.length) return { ok: true };
  try {
    const batchSize = 25;
    for (let i = 0; i < unique.length; i += batchSize) {
      const slice = unique.slice(i, i + batchSize);
      const result = await syncShipmentsByIds(slice, { runSmsEligibility: false });
      if (result.failure > 0 && result.success === 0) {
        return { ok: false, error: 'econt_refresh_all_failed' };
      }
    }
    return { ok: true };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : 'econt_refresh_failed' };
  }
}

export async function validateMessageBeforeSend(
  msg: Record<string, unknown>
): Promise<PreSendVerdict> {
  const mode = String(msg.mode ?? 'production');
  if (mode === 'report') {
    return {
      ok: true,
      renderedBody: String(msg.rendered_body),
      phoneE164: String(msg.phone_e164),
    };
  }

  const shipmentId = msg.econt_shipment_id ? String(msg.econt_shipment_id) : null;
  const eventType = String(msg.event_type) as SmsEventType;
  const cycleId = msg.recipient_cycle_id ? String(msg.recipient_cycle_id) : null;

  if (shipmentId && cycleId) {
    const { data: dup } = await supabaseAdmin
      .from('sms_messages')
      .select('id')
      .eq('dedup_key', String(msg.dedup_key))
      .neq('id', String(msg.id))
      .in('status', ['submitted', 'sent', 'delivered'])
      .maybeSingle();
    if (dup) {
      return { ok: false, reason: 'duplicate_already_sent', retryAt: deferMinutes(60) };
    }
    const { data: dupEvent } = await supabaseAdmin
      .from('sms_messages')
      .select('id')
      .eq('recipient_cycle_id', cycleId)
      .eq('event_type', eventType)
      .neq('id', String(msg.id))
      .in('status', ['submitted', 'sent', 'delivered'])
      .maybeSingle();
    if (dupEvent) {
      return { ok: false, reason: 'duplicate_already_sent', retryAt: deferMinutes(60) };
    }
  }

  if (!shipmentId) {
    if (mode === 'test') {
      return {
        ok: true,
        renderedBody: String(msg.rendered_body),
        phoneE164: String(msg.phone_e164),
      };
    }
    return { ok: false, reason: 'missing_shipment', retryAt: deferMinutes(30) };
  }

  const settings = await getSmsSettings();
  const { data: shipment } = await supabaseAdmin
    .from('econt_shipments')
    .select(
      'id, normalized_delivery_status, office_dwell_started_at, active_forward_operation_id, receiver_snapshot'
    )
    .eq('id', shipmentId)
    .maybeSingle();

  if (!shipment) return { ok: false, reason: 'shipment_not_found', retryAt: deferMinutes(30) };

  const normalized = String(shipment.normalized_delivery_status ?? '');
  if (TERMINAL.has(normalized)) {
    return { ok: false, reason: `terminal_${normalized}`, retryAt: deferMinutes(120) };
  }
  if (shipment.active_forward_operation_id) {
    return { ok: false, reason: 'forward_in_progress', retryAt: deferMinutes(30) };
  }

  const events = await loadEvents(shipmentId);
  const acceptanceAt = inferFirstAcceptanceAt(events);
  const dwell = shipment.office_dwell_started_at
    ? businessDwellDaysSince(
        String(shipment.office_dwell_started_at),
        new Date(),
        settings.holiday_dates
      )
    : 0;

  if (
    !milestoneStillValid({
      eventType,
      normalized,
      dwell,
      events,
      officeDwellStartedAt: shipment.office_dwell_started_at,
      acceptanceAt,
      watermark: settings.activation_watermark,
    })
  ) {
    return { ok: false, reason: 'milestone_no_longer_valid', retryAt: deferMinutes(60) };
  }

  if (cycleId) {
    const { data: cycle } = await supabaseAdmin
      .from('sms_recipient_cycles')
      .select('phone_e164, status')
      .eq('id', cycleId)
      .maybeSingle();
    if (!cycle || cycle.status !== 'active') {
      return { ok: false, reason: 'cycle_inactive', retryAt: deferMinutes(60) };
    }
    const cyclePhone = cycle.phone_e164 ? String(cycle.phone_e164) : null;
    const msgPhone = toE164(String(msg.phone_e164));
    if (cyclePhone && msgPhone && toE164(cyclePhone) !== msgPhone) {
      return { ok: false, reason: 'recipient_changed', retryAt: deferMinutes(30) };
    }
  }

  const ctx = await loadShipmentSmsContext(shipmentId);
  if (!ctx) return { ok: false, reason: 'context_load_failed', retryAt: deferMinutes(15) };

  const phone =
    mode === 'test'
      ? toE164(String(msg.phone_e164))
      : resolveProductionPhone(ctx.phoneE164, settings);
  if (!phone) {
    return { ok: false, reason: 'phone_not_allowed', retryAt: deferMinutes(120) };
  }

  const rendered = await renderSmsForEvent(eventType, ctx);
  return { ok: true, renderedBody: rendered.body, phoneE164: phone };
}