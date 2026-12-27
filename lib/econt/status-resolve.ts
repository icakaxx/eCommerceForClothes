import type { NormalizedShipmentStatus } from '@/lib/econt/types';
import { normalizeEcontStatus } from '@/lib/econt/status-mapper';
import { inferOfficeDwellStart, type TrackingEventRow } from '@/lib/econt/forward-dwell';
import { parseEcontTimestamp } from '@/lib/econt/timestamps';

export function apiTrackingEventsToRows(events: Array<Record<string, unknown>> | undefined): TrackingEventRow[] {
  if (!events?.length) return [];
  return events.map((ev) => {
    const when = parseEcontTimestamp(ev.time);
    return {
      event_time: when ? when.toISOString() : null,
      event_type: String(ev.destinationType ?? ev.type ?? ev.event ?? ''),
      description: String(ev.destinationDetails ?? ev.description ?? ev.name ?? ''),
      office: String(ev.officeName ?? ev.office ?? ''),
      original_payload: ev,
    };
  });
}

/** True when tracking shows the parcel at the receiver's delivery office (not pickup/hub). */
export function hasReceiverDeliveryOfficeEvidence(
  events: TrackingEventRow[],
  receiverSnapshot: unknown,
  orderEcontOffice?: string | null
): boolean {
  return inferOfficeDwellStart(events, receiverSnapshot, orderEcontOffice).startedAt !== null;
}

/**
 * Resolves normalized delivery status using Econt short status plus tracking evidence.
 * Distinguishes sender pickup office ("Приета в офис") from destination ("Пристигнала в офис").
 */
const TERMINAL: NormalizedShipmentStatus[] = ['delivered', 'returned', 'returning', 'cancelled'];

export function resolveNormalizedDeliveryStatus(params: {
  rawStatus?: string | null;
  trackingEvents?: Array<Record<string, unknown>>;
  receiverSnapshot?: unknown;
  orderEcontOffice?: string | null;
}): NormalizedShipmentStatus {
  const raw = String(params.rawStatus ?? '').trim();
  const rows = apiTrackingEventsToRows(params.trackingEvents);
  const atReceiverOffice = hasReceiverDeliveryOfficeEvidence(
    rows,
    params.receiverSnapshot,
    params.orderEcontOffice
  );

  const baseline = normalizeEcontStatus(raw || null);
  if (TERMINAL.includes(baseline)) return baseline;

  if (/пристигнала\s+в\s+офис|arrived\s+in\s+office/i.test(raw)) {
    return 'in_office';
  }
  if (/приета\s+в\s+офис/i.test(raw)) {
    return atReceiverOffice ? 'in_office' : 'accepted';
  }

  if (baseline === 'in_office') {
    return atReceiverOffice ? 'in_office' : baseline;
  }

  if (['out_for_delivery', 'in_transit', 'prepared', 'accepted'].includes(baseline)) {
    return baseline;
  }

  if (atReceiverOffice && baseline === 'unknown') return 'in_office';

  return baseline;
}