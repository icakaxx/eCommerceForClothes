/**
 * Read-only diagnostic for "Препрати пратки" eligibility.
 * Usage: node scripts/diagnose-forward-queue.mjs
 */
import { readFileSync, existsSync } from 'fs';
import { resolve, dirname } from 'path';
import { fileURLToPath } from 'url';
import { createClient } from '@supabase/supabase-js';

const __dirname = dirname(fileURLToPath(import.meta.url));
const root = resolve(__dirname, '..');

function loadEnv() {
  const path = resolve(root, '.env.local');
  if (!existsSync(path)) return;
  for (const line of readFileSync(path, 'utf8').split(/\r?\n/)) {
    const t = line.trim();
    if (!t || t.startsWith('#')) continue;
    const i = t.indexOf('=');
    if (i <= 0) continue;
    const key = t.slice(0, i).trim();
    let val = t.slice(i + 1).trim();
    if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
      val = val.slice(1, -1);
    }
    if (!process.env[key]) process.env[key] = val;
  }
}

loadEnv();

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!url || !key) {
  console.error('Missing NEXT_PUBLIC_SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY in .env.local');
  process.exit(1);
}

const supabase = createClient(url, key);

const OFFICE_EVENT_TYPES = new Set([
  'office',
  'in_delivery_office',
  'in_office',
  'arrived_in_office',
]);

function normalizeOfficeToken(value) {
  return value.trim().toLowerCase().replace(/\s+/g, ' ');
}

function eventLooksLikeOfficeArrival(ev) {
  const type = String(ev.event_type ?? '').toLowerCase();
  if (OFFICE_EVENT_TYPES.has(type)) return true;
  const desc = String(ev.description ?? '').toLowerCase();
  if (desc.includes('office') || desc.includes('офис') || desc.includes('arrived')) return true;
  const payload = ev.original_payload ?? {};
  const dest = String(payload.destinationType ?? '').toLowerCase();
  if (OFFICE_EVENT_TYPES.has(dest)) return true;
  return false;
}

function receiverOfficeHints(receiverSnapshot, orderEcontOffice) {
  const hints = [];
  if (orderEcontOffice?.trim()) hints.push(orderEcontOffice.trim());
  if (receiverSnapshot && typeof receiverSnapshot === 'object') {
    for (const k of ['officeName', 'officeCode', 'econtOffice']) {
      const v = receiverSnapshot[k];
      if (typeof v === 'string' && v.trim()) hints.push(v.trim());
    }
  }
  return [...new Set(hints.map(normalizeOfficeToken))].filter(Boolean);
}

function eventMatchesReceiverOffice(ev, hints) {
  if (hints.length === 0) return true;
  const office = normalizeOfficeToken(String(ev.office ?? ''));
  const desc = normalizeOfficeToken(String(ev.description ?? ''));
  return hints.some((h) => office.includes(h) || desc.includes(h) || h.includes(office));
}

function inferOfficeDwellStart(events, receiverSnapshot, orderEcontOffice) {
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
      return { startedAt: when, officeLabel: ev.office?.trim() || orderEcontOffice?.trim() || null, matched: 'hint_match' };
    }
  }

  if (sorted.length > 0) {
    const last = sorted[sorted.length - 1];
    if (eventLooksLikeOfficeArrival(last) && last.event_time) {
      const when = new Date(last.event_time);
      if (!Number.isNaN(when.getTime())) {
        return { startedAt: when, officeLabel: last.office?.trim() || null, matched: 'last_event_fallback' };
      }
    }
  }

  return { startedAt: null, officeLabel: null, matched: null };
}

function dwellHoursSince(startedAt, now = new Date()) {
  if (!startedAt) return null;
  const ms = now.getTime() - startedAt.getTime();
  if (ms < 0) return 0;
  return ms / (1000 * 60 * 60);
}

const THRESHOLD = (() => {
  const raw = process.env.ECONT_FORWARD_DWELL_HOURS;
  const n = raw ? Number(raw) : 72;
  return Number.isFinite(n) && n >= 1 ? Math.min(24 * 30, Math.floor(n)) : 72;
})();

const TERMINAL = new Set(['delivered', 'returned', 'returning', 'cancelled']);
const ACTIVE_FORWARD = new Set(['forwarding_in_progress', 'forwarded']);

function eligibility(row, dwellStart, now) {
  if (!row.shipment_number) return { eligible: false, reason: 'no_shipment_number', dwellHours: null };
  const internal = row.internal_forward_status ?? 'pending_contact';
  if (ACTIVE_FORWARD.has(internal)) return { eligible: false, reason: 'forward_active', dwellHours: null };
  const normalized = row.normalized_delivery_status ?? 'unknown';
  if (TERMINAL.has(normalized)) return { eligible: false, reason: 'terminal_status', dwellHours: null };
  if (normalized !== 'in_office') return { eligible: false, reason: 'not_in_office', dwellHours: null };
  const dwellHours = dwellHoursSince(dwellStart, now);
  if (dwellHours === null) return { eligible: false, reason: 'unknown_dwell', dwellHours: null };
  if (dwellHours < THRESHOLD) return { eligible: false, reason: 'under_threshold', dwellHours };
  return { eligible: true, reason: 'eligible', dwellHours };
}

function latestOfficeArrivalSimple(events) {
  let latest = null;
  for (const event of events) {
    const text = `${event.description ?? ''} ${event.event_type ?? ''}`.toLowerCase();
    if (!text.includes('офис') && !text.includes('office')) continue;
    if (text.includes('напуск') || text.includes('depart')) continue;
    if (!event.event_time) continue;
    if (!latest || event.event_time > latest) latest = event.event_time;
  }
  return latest;
}

const since120 = new Date();
since120.setDate(since120.getDate() - 120);

async function main() {
  const now = new Date();

  const { data: locks } = await supabase
    .from('econt_sync_runs')
    .select('id, sync_type, status, started_at, completed_at, error_summary')
    .eq('status', 'running')
    .order('started_at', { ascending: false })
    .limit(5);

  const { count: totalShipments } = await supabase
    .from('econt_shipments')
    .select('id', { count: 'exact', head: true });

  const { count: withNumber } = await supabase
    .from('econt_shipments')
    .select('id', { count: 'exact', head: true })
    .not('shipment_number', 'is', null);

  const { count: inWindow } = await supabase
    .from('econt_shipments')
    .select('id', { count: 'exact', head: true })
    .not('shipment_number', 'is', null)
    .gte('created_at', since120.toISOString());

  const { data: statusRows } = await supabase
    .from('econt_shipments')
    .select('normalized_delivery_status')
    .not('shipment_number', 'is', null);

  const byStatus = {};
  for (const r of statusRows ?? []) {
    const k = r.normalized_delivery_status ?? 'null';
    byStatus[k] = (byStatus[k] ?? 0) + 1;
  }

  const { data: shipments, error } = await supabase
    .from('econt_shipments')
    .select(
      `id, shipment_number, normalized_delivery_status, raw_delivery_status, internal_forward_status,
       office_dwell_started_at, office_dwell_office_name, last_sync_at, last_sync_error, created_at,
       receiver_snapshot, order_id`
    )
    .not('shipment_number', 'is', null)
    .gte('created_at', since120.toISOString())
    .order('created_at', { ascending: false })
    .limit(500);

  if (error) {
    console.error('Query failed (migration columns missing?):', error.message);
    process.exit(1);
  }

  const orderIds = [...new Set((shipments ?? []).map((r) => r.order_id).filter(Boolean))];
  const orderOfficeById = new Map();
  if (orderIds.length) {
    const { data: orders } = await supabase.from('orders').select('orderid, econtoffice').in('orderid', orderIds);
    for (const o of orders ?? []) orderOfficeById.set(o.orderid, o.econtoffice ?? null);
  }

  const reasonCounts = {};
  const eligibleList = [];
  let inOffice = 0;
  let withArrivalTs = 0;
  let withoutArrivalTs = 0;
  let over72h = 0;
  const samples = [];

  for (const row of shipments ?? []) {
    const orderOffice = orderOfficeById.get(row.order_id) ?? null;

    const { data: events } = await supabase
      .from('econt_tracking_events')
      .select('event_time, event_type, description, office, original_payload')
      .eq('shipment_id', row.id)
      .order('event_time', { ascending: true });

    const evs = events ?? [];
    const inferred = inferOfficeDwellStart(evs, row.receiver_snapshot, orderOffice);
    const persisted = row.office_dwell_started_at ? new Date(row.office_dwell_started_at) : null;
    const dwellStart = persisted ?? inferred.startedAt;

    if (row.normalized_delivery_status === 'in_office') inOffice += 1;
    if (dwellStart) withArrivalTs += 1;
    else withoutArrivalTs += 1;

    const dh = dwellHoursSince(dwellStart, now);
    if (dh !== null && dh >= THRESHOLD && row.normalized_delivery_status === 'in_office') over72h += 1;

    const el = eligibility(row, dwellStart, now);
    reasonCounts[el.reason] = (reasonCounts[el.reason] ?? 0) + 1;
    if (el.eligible) eligibleList.push(row.shipment_number);

    const shouldSample =
      row.normalized_delivery_status === 'in_office' ||
      (row.raw_delivery_status && String(row.raw_delivery_status).toLowerCase().includes('офис')) ||
      el.reason === 'unknown_dwell';

    if (shouldSample && samples.length < 12) {
      const officeEvents = evs.filter(eventLooksLikeOfficeArrival);
      const hubOnly = officeEvents.filter((ev) => !eventMatchesReceiverOffice(ev, receiverOfficeHints(row.receiver_snapshot, orderOffice)));
      samples.push({
        shipment_number: row.shipment_number,
        normalized: row.normalized_delivery_status,
        raw: row.raw_delivery_status,
        internal: row.internal_forward_status,
        orderOffice,
        receiverHints: receiverOfficeHints(row.receiver_snapshot, orderOffice),
        persisted_arrival: row.office_dwell_started_at,
        inferred_arrival: inferred.startedAt?.toISOString() ?? null,
        infer_match: inferred.matched,
        dwell_hours_db: dh !== null ? Math.round(dh * 10) / 10 : null,
        eligibility: el,
        last_sync_at: row.last_sync_at,
        last_sync_error: row.last_sync_error,
        event_count: evs.length,
        office_like_events: officeEvents.length,
        office_events_rejected_by_hint: hubOnly.length,
        latest_dashboard_arrival: latestOfficeArrivalSimple(evs),
        last_3_events: evs.slice(-3).map((e) => ({
          event_time: e.event_time,
          event_type: e.event_type,
          office: e.office,
          description: (e.description ?? '').slice(0, 80),
          destinationType: e.original_payload?.destinationType,
          officeCode: e.original_payload?.officeCode,
        })),
      });
    }
  }

  console.log(JSON.stringify({
    generatedAt: now.toISOString(),
    forwardModuleEnabled: process.env.ECONT_FORWARD_ENABLED !== 'false',
    dwellThresholdHours: THRESHOLD,
    syncLocksRunning: locks ?? [],
    shipmentCounts: {
      total: totalShipments,
      withShipmentNumber: withNumber,
      inForwardQueueWindow_120d: inWindow,
      analyzed: shipments?.length ?? 0,
    },
    normalizedStatusBreakdown: byStatus,
    forwardWindowAnalysis: {
      in_office_normalized: inOffice,
      with_arrival_timestamp_persisted_or_inferred: withArrivalTs,
      without_arrival_timestamp: withoutArrivalTs,
      in_office_and_dwell_gte_threshold_hours: over72h,
      eligible_count: eligibleList.length,
      eligible_shipment_numbers: eligibleList.slice(0, 20),
    },
    exclusionReasons_in_120d_window: reasonCounts,
    sampleUnclaimedOrInOffice: samples,
  }, null, 2));
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});