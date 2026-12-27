import 'server-only';

import { supabaseAdmin } from '@/lib/supabase/admin';
import {
  computeOfficeDwellFields,
  inferOfficeDwellStart,
  isEligibleForForwardQueue,
  type TrackingEventRow,
} from '@/lib/econt/forward-dwell';
import { resolveNormalizedDeliveryStatus } from '@/lib/econt/status-resolve';
import { forwardDwellThresholdHours } from '@/lib/econt/forward-config';

export type BackfillSkipReason =
  | 'not_in_office'
  | 'no_arrival_evidence'
  | 'unchanged'
  | 'missing_shipment';

export type BackfillOfficeDwellResult = {
  dryRun: boolean;
  scanned: number;
  updated: number;
  skipped: number;
  failed: number;
  skipReasons: Record<string, number>;
  eligibleAfterBackfill: number;
  samples: Array<{ shipmentNumber: string; arrival: string | null; action: string }>;
};

async function loadOrderOffices(orderIds: string[]): Promise<Map<string, string | null>> {
  const map = new Map<string, string | null>();
  const unique = [...new Set(orderIds.filter(Boolean))];
  if (unique.length === 0) return map;
  const { data } = await supabaseAdmin.from('orders').select('orderid, econtoffice').in('orderid', unique);
  for (const row of data ?? []) {
    map.set(row.orderid, row.econtoffice ?? null);
  }
  return map;
}

export async function backfillOfficeDwellTimestamps(params: {
  dryRun: boolean;
  limit?: number;
}): Promise<BackfillOfficeDwellResult> {
  const dryRun = params.dryRun;
  const limit = params.limit ?? 2000;

  const { data: shipments, error } = await supabaseAdmin
    .from('econt_shipments')
    .select(
      'id, shipment_number, order_id, normalized_delivery_status, raw_delivery_status, office_dwell_started_at, office_dwell_office_name, receiver_snapshot'
    )
    .not('shipment_number', 'is', null)
    .order('created_at', { ascending: false })
    .limit(limit);

  if (error) throw error;

  const orderOffices = await loadOrderOffices((shipments ?? []).map((s) => s.order_id));

  const result: BackfillOfficeDwellResult = {
    dryRun,
    scanned: shipments?.length ?? 0,
    updated: 0,
    skipped: 0,
    failed: 0,
    skipReasons: {},
    eligibleAfterBackfill: 0,
    samples: [],
  };

  const bumpSkip = (reason: string) => {
    result.skipped += 1;
    result.skipReasons[reason] = (result.skipReasons[reason] ?? 0) + 1;
  };

  const threshold = forwardDwellThresholdHours();
  const now = new Date();

  const terminal = new Set(['delivered', 'returned', 'returning', 'cancelled']);

  for (const row of shipments ?? []) {
    if (!row.id) {
      bumpSkip('missing_shipment');
      continue;
    }

    if (terminal.has(String(row.normalized_delivery_status ?? ''))) {
      bumpSkip('terminal_status');
      continue;
    }

    const orderOffice = orderOffices.get(row.order_id) ?? null;

    const { data: events } = await supabaseAdmin
      .from('econt_tracking_events')
      .select('event_time, event_type, description, office, original_payload')
      .eq('shipment_id', row.id)
      .order('event_time', { ascending: true });

    const eventRows = (events ?? []) as TrackingEventRow[];

    const reconciledStatus = resolveNormalizedDeliveryStatus({
      rawStatus: row.raw_delivery_status,
      trackingEvents: eventRows.map((e) => ({
        time: e.event_time,
        destinationType: e.event_type,
        destinationDetails: e.description,
        officeName: e.office,
        ...((e.original_payload as object) ?? {}),
      })),
      receiverSnapshot: row.receiver_snapshot,
      orderEcontOffice: orderOffice,
    });

    const normalized = reconciledStatus;

    if (normalized !== 'in_office') {
      bumpSkip('not_in_office');
      continue;
    }

    const inferred = inferOfficeDwellStart(eventRows, row.receiver_snapshot, orderOffice);
    if (!inferred.startedAt) {
      bumpSkip('no_arrival_evidence');
      if (result.samples.length < 8) {
        result.samples.push({
          shipmentNumber: String(row.shipment_number),
          arrival: null,
          action: 'skip_no_arrival_evidence',
        });
      }
      continue;
    }

    const patch = computeOfficeDwellFields({
      normalizedStatus: normalized,
      officeDwellStartedAt: row.office_dwell_started_at,
      officeDwellOfficeName: row.office_dwell_office_name,
      events: eventRows,
      receiverSnapshot: row.receiver_snapshot,
      orderEcontOffice: orderOffice,
    });

    const sameDwell =
      (row.office_dwell_started_at ?? null) === patch.office_dwell_started_at &&
      (row.office_dwell_office_name ?? null) === (patch.office_dwell_office_name ?? null);
    const sameStatus = row.normalized_delivery_status === normalized;

    if (sameDwell && sameStatus) {
      bumpSkip('unchanged');
    } else if (dryRun) {
      result.updated += 1;
      if (result.samples.length < 12) {
        result.samples.push({
          shipmentNumber: String(row.shipment_number),
          arrival: patch.office_dwell_started_at,
          action: 'would_update',
        });
      }
    } else {
      try {
        const { error: upError } = await supabaseAdmin
          .from('econt_shipments')
          .update({
            normalized_delivery_status: normalized,
            office_dwell_started_at: patch.office_dwell_started_at,
            office_dwell_office_name: patch.office_dwell_office_name,
            updated_at: new Date().toISOString(),
          })
          .eq('id', row.id);
        if (upError) throw upError;
        result.updated += 1;
      } catch {
        result.failed += 1;
      }
    }

    const eligibility = isEligibleForForwardQueue({
      normalizedStatus: normalized,
      internalForwardStatus: 'pending_contact',
      dwellStartedAt: patch.office_dwell_started_at ? new Date(patch.office_dwell_started_at) : null,
      hasShipmentNumber: true,
      now,
    });
    if (eligibility.eligible) result.eligibleAfterBackfill += 1;
  }

  return result;
}