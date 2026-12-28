import type { TrackingEventRow } from '@/lib/econt/forward-dwell';
import type { NormalizedShipmentStatus } from '@/lib/econt/types';

const ACCEPTANCE_DEST_TYPES = new Set([
  'in_pickup_office',
  'departure_from_office',
  'departure_from_sender_office',
  'courier',
  'in_courier',
]);

export function hasPhysicalAcceptanceEvidence(params: {
  normalized: NormalizedShipmentStatus | string | null;
  events: TrackingEventRow[];
  acceptedAtIso?: string | null;
}): boolean {
  if (params.acceptedAtIso) return true;
  for (const ev of params.events) {
    const payload = ev.original_payload ?? {};
    const dest = String(payload.destinationType ?? ev.event_type ?? '').toLowerCase();
    if (ACCEPTANCE_DEST_TYPES.has(dest)) return true;
  }
  const n = String(params.normalized ?? '');
  if (['in_transit', 'in_office', 'accepted', 'delivered', 'returned'].includes(n)) {
    const hasNonPrepared = params.events.some((ev) => {
      const dest = String(ev.original_payload?.destinationType ?? ev.event_type ?? '').toLowerCase();
      return dest && dest !== 'prepared';
    });
    if (hasNonPrepared) return true;
  }
  return false;
}

export function inferFirstAcceptanceAt(events: TrackingEventRow[]): string | null {
  let best: Date | null = null;
  for (const ev of events) {
    const payload = ev.original_payload ?? {};
    const dest = String(payload.destinationType ?? ev.event_type ?? '').toLowerCase();
    if (!ACCEPTANCE_DEST_TYPES.has(dest)) continue;
    const when = ev.event_time ? new Date(ev.event_time) : null;
    if (!when || Number.isNaN(when.getTime())) continue;
    if (!best || when < best) best = when;
  }
  return best ? best.toISOString() : null;
}