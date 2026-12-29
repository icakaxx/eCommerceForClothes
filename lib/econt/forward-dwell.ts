import 'server-only';

import type { NormalizedShipmentStatus } from '@/lib/econt/types';
import { forwardDwellThresholdHours } from '@/lib/econt/forward-config';

/** Final receiver office — not pickup, hub transit, or courier routing. */
const FINAL_DELIVERY_OFFICE_TYPES = new Set(['office', 'in_delivery_office', 'in_office', 'arrived_in_office']);

const NON_RECEIVER_OFFICE_TYPES = new Set([
  'in_pickup_office',
  'arrival_departure_from_hub',
  'courier_direction',
  'prepared',
  'failed_delivery',
  'redirect',
  'return',
  'is_returning_to_sender',
  'returned_to_sender',
]);

export type TrackingEventRow = {
  event_time?: string | null;
  event_type?: string | null;
  description?: string | null;
  office?: string | null;
  original_payload?: Record<string, unknown> | null;
};

function normalizeOfficeToken(value: string): string {
  return value
    .trim()
    .toLowerCase()
    .replace(/[^\p{L}\d]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function officeTokens(value: string): string[] {
  return normalizeOfficeToken(value)
    .split(' ')
    .filter((t) => t.length > 1);
}

function officesFuzzyMatch(a: string, b: string): boolean {
  if (!a || !b) return false;
  if (a.includes(b) || b.includes(a)) return true;
  const ta = officeTokens(a);
  const tb = officeTokens(b);
  if (!ta.length || !tb.length) return false;
  const tbSet = new Set(tb);
  let overlap = 0;
  for (const t of ta) {
    if (tbSet.has(t)) overlap += 1;
  }
  const need = Math.min(2, Math.min(ta.length, tb.length));
  return overlap >= need;
}

function eventDestinationType(ev: TrackingEventRow): string {
  const payload = ev.original_payload ?? {};
  return String(payload.destinationType ?? ev.event_type ?? '').toLowerCase();
}

function eventLooksLikeOfficeArrival(ev: TrackingEventRow): boolean {
  const dest = eventDestinationType(ev);
  if (!dest) return false;
  if (NON_RECEIVER_OFFICE_TYPES.has(dest)) return false;
  return FINAL_DELIVERY_OFFICE_TYPES.has(dest);
}

function receiverOfficeHints(receiverSnapshot: unknown, orderEcontOffice?: string | null): string[] {
  const hints: string[] = [];
  if (orderEcontOffice?.trim()) hints.push(orderEcontOffice.trim());
  if (receiverSnapshot && typeof receiverSnapshot === 'object') {
    const r = receiverSnapshot as Record<string, unknown>;
    for (const key of ['officeName', 'officeCode', 'econtOffice']) {
      const v = r[key];
      if (typeof v === 'string' && v.trim()) hints.push(v.trim());
    }
  }
  return [...new Set(hints.map(normalizeOfficeToken))].filter(Boolean);
}

function eventMatchesReceiverOffice(ev: TrackingEventRow, hints: string[]): boolean {
  if (hints.length === 0) return true;
  const office = normalizeOfficeToken(String(ev.office ?? ''));
  const desc = normalizeOfficeToken(String(ev.description ?? ''));
  const blob = `${office} ${desc}`.trim();
  return hints.some((h) => officesFuzzyMatch(blob, h));
}

export function inferOfficeDwellStart(
  events: TrackingEventRow[],
  receiverSnapshot: unknown,
  orderEcontOffice?: string | null
): { startedAt: Date | null; officeLabel: string | null } {
  const hints = receiverOfficeHints(receiverSnapshot, orderEcontOffice);
  const sorted = [...events].sort((a, b) => {
    const ta = a.event_time ? new Date(a.event_time).getTime() : 0;
    const tb = b.event_time ? new Date(b.event_time).getTime() : 0;
    return ta - tb;
  });

  for (const ev of sorted) {
    if (!eventLooksLikeOfficeArrival(ev)) continue;
    if (!eventMatchesReceiverOffice(ev, hints)) continue;
    const when = ev.event_time ? new Date(ev.event_time) : null;
    if (when && !Number.isNaN(when.getTime())) {
      return {
        startedAt: when,
        officeLabel: ev.office?.trim() || orderEcontOffice?.trim() || null,
      };
    }
  }

  return { startedAt: null, officeLabel: null };
}

export function dwellHoursSince(startedAt: Date | null, now = new Date()): number | null {
  if (!startedAt) return null;
  const ms = now.getTime() - startedAt.getTime();
  if (ms < 0) return 0;
  return ms / (1000 * 60 * 60);
}

const TERMINAL_NORMALIZED: Set<NormalizedShipmentStatus> = new Set([
  'delivered',
  'returned',
  'returning',
  'cancelled',
]);

const ACTIVE_FORWARD_INTERNAL = new Set([
  'forwarding_in_progress',
  'forwarded',
]);

export function isEligibleForForwardQueue(params: {
  normalizedStatus: string | null;
  internalForwardStatus: string | null;
  dwellStartedAt: Date | null;
  hasShipmentNumber: boolean;
  now?: Date;
}): { eligible: boolean; dwellHours: number | null; reason?: string } {
  if (!params.hasShipmentNumber) {
    return { eligible: false, dwellHours: null, reason: 'no_shipment_number' };
  }

  const internal = params.internalForwardStatus ?? 'pending_contact';
  if (ACTIVE_FORWARD_INTERNAL.has(internal)) {
    return { eligible: false, dwellHours: null, reason: 'forward_active' };
  }

  const normalized = (params.normalizedStatus ?? 'unknown') as NormalizedShipmentStatus;
  if (TERMINAL_NORMALIZED.has(normalized)) {
    return { eligible: false, dwellHours: null, reason: 'terminal_status' };
  }

  if (normalized !== 'in_office') {
    return { eligible: false, dwellHours: null, reason: 'not_in_office' };
  }

  const dwellHours = dwellHoursSince(params.dwellStartedAt, params.now);
  if (dwellHours === null) {
    return { eligible: false, dwellHours: null, reason: 'unknown_dwell' };
  }

  const threshold = forwardDwellThresholdHours();
  if (dwellHours < threshold) {
    return { eligible: false, dwellHours, reason: 'under_threshold' };
  }

  return { eligible: true, dwellHours };
}

export function mergeDwellStart(
  persisted: Date | null,
  inferred: Date | null,
  normalized: string | null,
  _previousNormalized?: string | null
): Date | null {
  if (normalized !== 'in_office') return null;
  if (persisted) return persisted;
  if (inferred) return inferred;
  return null;
}

export function computeOfficeDwellFields(params: {
  normalizedStatus: string | null;
  previousNormalized?: string | null;
  officeDwellStartedAt: Date | string | null;
  officeDwellOfficeName?: string | null;
  events: TrackingEventRow[];
  receiverSnapshot: unknown;
  orderEcontOffice?: string | null;
}): { office_dwell_started_at: string | null; office_dwell_office_name: string | null } {
  const persisted = params.officeDwellStartedAt
    ? new Date(params.officeDwellStartedAt)
    : null;
  const persistedValid =
    persisted && !Number.isNaN(persisted.getTime()) ? persisted : null;

  const inferred = inferOfficeDwellStart(
    params.events,
    params.receiverSnapshot,
    params.orderEcontOffice
  );

  const merged = mergeDwellStart(
    persistedValid,
    inferred.startedAt,
    params.normalizedStatus,
    params.previousNormalized
  );

  const officeName =
    params.normalizedStatus === 'in_office'
      ? params.officeDwellOfficeName?.trim() || inferred.officeLabel || null
      : null;

  return {
    office_dwell_started_at: merged ? merged.toISOString() : null,
    office_dwell_office_name: officeName,
  };
}