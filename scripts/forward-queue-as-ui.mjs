import { readFileSync } from 'fs';
import { resolve, dirname } from 'path';
import { fileURLToPath } from 'url';
import { createClient } from '@supabase/supabase-js';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
for (const line of readFileSync(resolve(root, '.env.local'), 'utf8').split(/\r?\n/)) {
  const t = line.trim();
  if (!t || t.startsWith('#')) continue;
  const i = t.indexOf('=');
  if (i <= 0) continue;
  const key = t.slice(0, i).trim();
  let val = t.slice(i + 1).trim();
  if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) val = val.slice(1, -1);
  if (!process.env[key]) process.env[key] = val;
}

const THRESHOLD = 72;
const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY);
const since = new Date();
since.setDate(since.getDate() - 120);

// Same eligibility as listForwardQueue (DB column only, no inference at read time)
const { data: rows } = await sb
  .from('econt_shipments')
  .select('shipment_number, normalized_delivery_status, internal_forward_status, office_dwell_started_at, raw_delivery_status')
  .not('shipment_number', 'is', null)
  .gte('created_at', since.toISOString());

const reasons = {};
let eligible = 0;
const inOffice = (rows ?? []).filter((r) => r.normalized_delivery_status === 'in_office');
for (const row of rows ?? []) {
  let reason = 'eligible';
  if (!row.shipment_number) reason = 'no_shipment_number';
  else if (['forwarding_in_progress', 'forwarded'].includes(row.internal_forward_status ?? '')) reason = 'forward_active';
  else if (['delivered', 'returned', 'returning', 'cancelled'].includes(row.normalized_delivery_status ?? '')) reason = 'terminal_status';
  else if (row.normalized_delivery_status !== 'in_office') reason = 'not_in_office';
  else if (!row.office_dwell_started_at) reason = 'unknown_dwell';
  else {
    const h = (Date.now() - new Date(row.office_dwell_started_at).getTime()) / 3600000;
    if (h < THRESHOLD) reason = 'under_threshold';
    else reason = 'eligible';
  }
  reasons[reason] = (reasons[reason] ?? 0) + 1;
  if (reason === 'eligible') eligible++;
}

let over72 = 0;
for (const r of inOffice) {
  if (!r.office_dwell_started_at) continue;
  const h = (Date.now() - new Date(r.office_dwell_started_at).getTime()) / 3600000;
  if (h >= THRESHOLD) over72++;
}

console.log(JSON.stringify({
  mode: 'listForwardQueue_logic_without_orders_join',
  total_in_window: rows?.length ?? 0,
  in_office: inOffice.length,
  with_arrival_ts: inOffice.filter((r) => r.office_dwell_started_at).length,
  without_arrival_ts: inOffice.filter((r) => !r.office_dwell_started_at).length,
  over_72h_with_ts: over72,
  eligible,
  exclusionReasons: reasons,
  in_office_unknown_dwell_awbs: inOffice.filter((r) => !r.office_dwell_started_at).map((r) => ({
    awb: r.shipment_number,
    raw: r.raw_delivery_status,
  })),
}, null, 2));