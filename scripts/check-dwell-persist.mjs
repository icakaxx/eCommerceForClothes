import { readFileSync, existsSync } from 'fs';
import { resolve, dirname } from 'path';
import { fileURLToPath } from 'url';
import { createClient } from '@supabase/supabase-js';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const path = resolve(root, '.env.local');
for (const line of readFileSync(path, 'utf8').split(/\r?\n/)) {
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

const q1 = await sb
  .from('econt_shipments')
  .select('id', { count: 'exact', head: true })
  .eq('normalized_delivery_status', 'in_office')
  .not('office_dwell_started_at', 'is', null);

const q2 = await sb.from('econt_shipments').select('id, order_id, orders(econtoffice)').limit(1);
const q4 = await sb
  .from('econt_shipments')
  .select('id, order_id, orders!econt_shipments_order_id_fkey(econtoffice)')
  .limit(1);

console.log('in_office_with_office_dwell_started_at:', q1.count, q1.error?.message ?? '');
console.log('ambiguous orders(econtoffice):', q2.error?.message ?? 'ok');
console.log('hint orders!econt_shipments_order_id_fkey:', q4.error?.message ?? 'ok', q4.data?.[0]);