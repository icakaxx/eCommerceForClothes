import 'server-only';

import type { NormalizedShipmentStatus } from '@/lib/econt/types';
import { parseEcontTimestamp } from '@/lib/econt/tracking';
import { forwardDwellThresholdHours } from '@/lib/econt/forward-config';

const OFFICE_EVENT_TYPES = new Set([
  'office',
  'in_delivery_office',
  'in_office',
  'arrived_in_office',
]);

export type TrackingEventRow = {
  event_time?: string | null;
  event_type?: string | null;
  description?: string | null;
  office?: string | null;
  original_payload?: Record<string, unknown> | null;
};

function normalizeOfficeToken(value: string): string {
  return value.trim().toLowerCase().replace(/\s+/g, ' ');
}

function eventLooksLikeOfficeArrival(ev: TrackingEventRow): boolean {
  const type = String(ev.event_type ?? '').toLowerCase();
  if (OFFICE_EVENT_TYPES.has(type)) return true;
  const desc = String(ev.description ?? '').toLowerCase();
  if (desc.includes('office') || desc.includes('офис') || desc.includes('arrived')) return true;
  const payload = ev.original_payload ?? {};
  const dest = String(payload.destinationType ?? '').toLowerCase();
  if (OFFICE_EVENT_TYPES.has(dest)) return true;
  return false;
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
  return hints.some((h) => office.includes(h) || desc.includes(h) || h.includes(office));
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

  if (sorted.length > 0) {
    const last = sorted[sorted.length - 1];
    if (eventLooksLikeOfficeArrival(last) && last.event_time) {
      const when = new Date(last.event_time);
      if (!Number.isNaN(when.getTime())) {
        return { startedAt: when, officeLabel: last.office?.trim() || null };
      }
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
  previousNormalized?: string | null
): Date | null {
  if (normalized !== 'in_office') return null;
  if (persisted) return persisted;
  if (inferred) return inferred;
  if (previousNormalized !== 'in_office' && normalized === 'in_office') {
    return new Date();
  }
  return null;
}