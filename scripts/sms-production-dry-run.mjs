/**
 * Read-only SMS dry-run aligned with production eligibility rules (v2).
 * node scripts/sms-production-dry-run.mjs
 */
import { readFileSync } from 'fs';
import { createClient } from '@supabase/supabase-js';

function loadEnv() {
  try {
    const raw = readFileSync('.env.local', 'utf8');
    for (const line of raw.split('\n')) {
      const t = line.trim();
      if (!t || t.startsWith('#')) continue;
      const i = t.indexOf('=');
      if (i < 0) continue;
      const k = t.slice(0, i);
      let v = t.slice(i + 1);
      if (!process.env[k]) process.env[k] = v;
    }
  } catch {
    /* */
  }
}
loadEnv();

const supabase = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY);
const simAt = new Date(process.env.DRY_RUN_AT ?? '2026-12-29T10:00:00+02:00');
const TERMINAL = new Set(['delivered', 'returned', 'cancelled']);
const ACCEPTANCE = new Set(['in_pickup_office', 'departure_from_office', 'departure_from_sender_office', 'courier', 'in_courier']);

function localParts(date) {
  const fmt = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Sofia', year: 'numeric', month: '2-digit', day: '2-digit' });
  const parts = fmt.formatToParts(date);
  const y = +parts.find((p) => p.type === 'year').value;
  const m = +parts.find((p) => p.type === 'month').value;
  const d = +parts.find((p) => p.type === 'day').value;
  const weekday = new Intl.DateTimeFormat('en-US', { timeZone: 'Europe/Sofia', weekday: 'short' }).format(date);
  const map = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };
  return { y, m, d, dow: map[weekday] ?? 0, dateKey: `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}` };
}

function businessDwell(arrivalIso, now, holidays = []) {
  const h = new Set(holidays);
  const fmtKey = (date) => localParts(date).dateKey;
  const arrivalKey = fmtKey(new Date(arrivalIso));
  const nowKey = fmtKey(now);
  if (nowKey < arrivalKey) return 0;
  let cursor = arrivalKey;
  let dwell = 0;
  for (let i = 0; i < 400 && cursor < nowKey; i++) {
    const [y, m, d] = cursor.split('-').map(Number);
    const utc = new Date(Date.UTC(y, m - 1, d));
    utc.setUTCDate(utc.getUTCDate() + 1);
    const nx = `${utc.getUTCFullYear()}-${String(utc.getUTCMonth() + 1).padStart(2, '0')}-${String(utc.getUTCDate()).padStart(2, '0')}`;
    if (!h.has(nx)) {
      const [yy, mm, dd] = nx.split('-').map(Number);
      if (new Date(Date.UTC(yy, mm - 1, dd)).getUTCDay() !== 0 && nx <= nowKey) dwell += 1;
    }
    cursor = nx;
  }
  return dwell;
}

function dwellMilestone(d) {
  if (d === 1) return 'dwell_day_1';
  if (d === 2) return 'dwell_day_2';
  if (d === 3) return 'dwell_day_3';
  return null;
}

function maskPhone(p) {
  if (!p) return '(none)';
  const s = String(p);
  return s.length < 8 ? '***' : `${s.slice(0, 6)}***${s.slice(-3)}`;
}

function inferAcceptanceAt(events) {
  let best = null;
  for (const ev of events) {
    const dest = String(ev.original_payload?.destinationType ?? ev.event_type ?? '').toLowerCase();
    if (!ACCEPTANCE.has(dest)) continue;
    const t = ev.event_time ? new Date(ev.event_time) : null;
    if (t && (!best || t < best)) best = t;
  }
  return best ? best.toISOString() : null;
}

function afterWatermark(ts, wm) {
  if (!wm) return true;
  if (!ts) return false;
  return new Date(ts) >= new Date(wm);
}

async function main() {
  const { data: settings } = await supabase.from('sms_settings').select('*').eq('id', 1).maybeSingle();
  const holidays = Array.isArray(settings?.holiday_dates) ? settings.holiday_dates.map(String) : [];
  const watermark = settings?.activation_watermark ?? null;
  const productionSim = process.env.DRY_RUN_PRODUCTION === '1';
  const testMode =
    !productionSim && settings?.test_mode !== false && process.env.SMS_TEST_MODE !== 'false';
  const pipelineWouldRun =
    (process.env.SMS_ENABLED === 'true' || productionSim) && settings?.master_enabled === true;

  const { data: shipments } = await supabase
    .from('econt_shipments')
    .select(
      'id, shipment_number, order_id, normalized_delivery_status, office_dwell_started_at, office_dwell_office_name, receiver_snapshot, updated_at'
    )
    .not('shipment_number', 'is', null);

  const active = (shipments ?? []).filter((s) => !TERMINAL.has(String(s.normalized_delivery_status ?? '')));
  const ids = active.map((s) => s.id);
  const { data: allEvents } = ids.length
    ? await supabase.from('econt_tracking_events').select('shipment_id, event_time, event_type, original_payload').in('shipment_id', ids)
    : { data: [] };
  const byShip = new Map();
  for (const e of allEvents ?? []) {
    const a = byShip.get(e.shipment_id) ?? [];
    a.push(e);
    byShip.set(e.shipment_id, a);
  }

  const { data: priorSms } = await supabase
    .from('sms_messages')
    .select('econt_shipment_id, event_type, status, mode')
    .in('event_type', ['accepted', 'arrived_office', 'dwell_day_1', 'dwell_day_2', 'dwell_day_3']);

  const sent = new Map();
  for (const m of priorSms ?? []) {
    if (m.mode === 'test') continue;
    if (!['sent', 'delivered', 'submitted'].includes(m.status)) continue;
    const s = sent.get(m.econt_shipment_id) ?? new Set();
    s.add(m.event_type);
    sent.set(m.econt_shipment_id, s);
  }

  const buckets = { SMS1: [], SMS2: [], SMS3: [], SMS4: [], SMS5: [] };
  const excluded = [];
  const multiRisk = [];
  const simLocal = localParts(simAt);

  for (const s of active) {
    const events = byShip.get(s.id) ?? [];
    const sentSet = sent.get(s.id) ?? new Set();
    const snap = s.receiver_snapshot ?? {};
    const phone = snap.phones?.[0] ?? snap.phone;
    const office = s.office_dwell_office_name ?? snap.officeName ?? '(unknown)';
    const norm = String(s.normalized_delivery_status ?? '');
    const acceptanceAt = inferAcceptanceAt(events);
    const dwell = s.office_dwell_started_at ? businessDwell(s.office_dwell_started_at, simAt, holidays) : 0;
    const dwellEv = dwellMilestone(dwell);

    const types = [];
    if (acceptanceAt && afterWatermark(acceptanceAt, watermark) && !sentSet.has('accepted') && ['in_transit', 'in_office', 'accepted'].includes(norm))
      types.push('accepted');
    if (norm === 'in_office' && s.office_dwell_started_at && afterWatermark(s.office_dwell_started_at, watermark) && !sentSet.has('arrived_office'))
      types.push('arrived_office');
    if (dwellEv && simLocal.dow !== 0 && !holidays.includes(simLocal.dateKey) && !sentSet.has(dwellEv)) types.push(dwellEv);

    const dwellSms = types.filter((t) => t.startsWith('dwell_'));
    if (dwellSms.length > 1) multiRisk.push({ awb: s.shipment_number, dwellSms });

    const push = (label, type, extra = {}) => {
      const row = {
        awb: s.shipment_number,
        orderId: s.order_id,
        customer: maskPhone(phone),
        office,
        arrival: s.office_dwell_started_at,
        dwell,
        sms: label,
        sendAt: `${simLocal.dateKey} ${String(settings?.reminder_time ?? '10:00').slice(0, 5)} Europe/Sofia`,
        preview: `(template ${type} — products/COD from order ${s.order_id})`,
        ...extra,
      };
      if (testMode && phone && !['+359879119936', '+359879191128'].includes(String(phone).replace(/\s/g, ''))) {
        excluded.push({ ...row, reason: 'test_mode_not_allowlisted' });
        return;
      }
      if (!pipelineWouldRun) {
        excluded.push({ ...row, reason: 'pipeline_inactive_SMS_ENABLED_or_master' });
        return;
      }
      if (dwell > 3 && type.startsWith('dwell_')) {
        excluded.push({ ...row, reason: 'dwell_over_3_forwarding_queue' });
        return;
      }
      buckets[label].push(row);
    };

    if (types.includes('accepted')) push('SMS1', 'accepted', { acceptanceAt });
    if (types.includes('arrived_office')) push('SMS2', 'arrived_office');
    if (types.includes('dwell_day_1')) push('SMS3', 'dwell_day_1');
    if (types.includes('dwell_day_2')) push('SMS4', 'dwell_day_2');
    if (types.includes('dwell_day_3')) push('SMS5', 'dwell_day_3');
  }

  console.log(
    JSON.stringify(
      {
        rulesVersion: 'v2-exact-dwell',
        simulationAt: simAt.toISOString(),
        pipelineWouldRun,
        testMode,
        activation_watermark: watermark,
        counts: {
          active: active.length,
          SMS1: buckets.SMS1.length,
          SMS2: buckets.SMS2.length,
          SMS3: buckets.SMS3.length,
          SMS4: buckets.SMS4.length,
          SMS5: buckets.SMS5.length,
          multiDwellRiskCount: multiRisk.length,
          excluded: excluded.length,
        },
        samples: {
          SMS1: buckets.SMS1.slice(0, 5),
          SMS2: buckets.SMS2.slice(0, 5),
          SMS3: buckets.SMS3.slice(0, 5),
          SMS4: buckets.SMS4.slice(0, 5),
          SMS5: buckets.SMS5.slice(0, 8),
        },
        excludedReasons: Object.fromEntries(
          [...excluded.reduce((m, e) => m.set(e.reason, (m.get(e.reason) ?? 0) + 1), new Map())]
        ),
        multiDwellRisk: multiRisk,
      },
      null,
      2
    )
  );
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});