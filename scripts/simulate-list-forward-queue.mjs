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

const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY);
const ORDER_JOIN = `orderid, econtoffice`;

const since = new Date();
since.setDate(since.getDate() - 120);

const { data, error } = await sb
  .from('econt_shipments')
  .select(
    `id, order_id, shipment_number, normalized_delivery_status, internal_forward_status,
     office_dwell_started_at, orders(${ORDER_JOIN})`
  )
  .not('shipment_number', 'is', null)
  .gte('created_at', since.toISOString())
  .limit(5);

console.log('listForwardQueue select error:', error?.message ?? 'none');
console.log('rows:', data?.length ?? 0);

let eligible = 0;
let unknownDwellInOffice = 0;
for (const row of data ?? []) {
  if (row.normalized_delivery_status !== 'in_office') continue;
  if (!row.office_dwell_started_at) {
    unknownDwellInOffice++;
    continue;
  }
  const h = (Date.now() - new Date(row.office_dwell_started_at).getTime()) / 3600000;
  if (h >= 72) eligible++;
}

const all = await sb
  .from('econt_shipments')
  .select('normalized_delivery_status, office_dwell_started_at')
  .eq('normalized_delivery_status', 'in_office')
  .not('shipment_number', 'is', null);

let elAll = 0;
let ud = 0;
for (const r of all.data ?? []) {
  if (!r.office_dwell_started_at) {
    ud++;
    continue;
  }
  const h = (Date.now() - new Date(r.office_dwell_started_at).getTime()) / 3600000;
  if (h >= 72) elAll++;
}

console.log('ALL in_office: eligible via DB column only:', elAll, 'unknown_dwell:', ud);