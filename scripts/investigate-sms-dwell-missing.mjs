/**
 * Read-only: AWBs with in_office but null office_dwell_started_at — classify pickup vs destination.
 */
import { readFileSync } from 'fs';
import { createClient } from '@supabase/supabase-js';

function loadEnv() {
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
}
loadEnv();

const supabase = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY);

const PICKUP = new Set(['in_pickup_office', 'prepared']);
const DEST = new Set(['office', 'in_delivery_office', 'in_office', 'arrived_in_office']);

const AWBS = ['1055340195847', '1055340207472', '1055340196714', '1055340197094'];

async function main() {
  const { data: rows } = await supabase
    .from('econt_shipments')
    .select('id, shipment_number, normalized_delivery_status, office_dwell_office_name, receiver_snapshot, order_id')
  .in('shipment_number', AWBS);

  const out = [];
  for (const row of rows ?? []) {
    const { data: order } = await supabase
      .from('orders')
      .select('econtoffice')
      .eq('orderid', row.order_id)
      .maybeSingle();
    const { data: events } = await supabase
      .from('econt_tracking_events')
      .select('event_time, event_type, office, description, original_payload')
      .eq('shipment_id', row.id)
      .order('event_time', { ascending: false })
      .limit(15);

    let pickupOnly = false;
    let destHint = false;
    for (const ev of events ?? []) {
      const dest = String(ev.original_payload?.destinationType ?? ev.event_type ?? '').toLowerCase();
      if (PICKUP.has(dest)) pickupOnly = true;
      if (DEST.has(dest)) destHint = true;
    }

    out.push({
      awb: row.shipment_number,
      normalized: row.normalized_delivery_status,
      orderOffice: order?.econtoffice ?? null,
      lastEvents: (events ?? []).slice(0, 5).map((e) => ({
        time: e.event_time,
        type: e.original_payload?.destinationType ?? e.event_type,
        office: e.office,
      })),
      recommendation:
        destHint && !pickupOnly
          ? 'safe_to_infer_destination_arrival'
          : pickupOnly && !destHint
            ? 'likely_sender_pickup_office_do_not_backfill_dwell'
            : 'manual_review',
    });
  }
  console.log(JSON.stringify(out, null, 2));
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});