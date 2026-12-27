import 'server-only';

import { supabaseAdmin } from '@/lib/supabase/admin';
import {
  FORWARD_INTERNAL_STATUSES,
  type ForwardInternalStatus,
  forwardDwellThresholdHours,
  forwardModuleEnabled,
} from '@/lib/econt/forward-config';
import {
  dwellHoursSince,
  isEligibleForForwardQueue,
  type TrackingEventRow,
} from '@/lib/econt/forward-dwell';
import { orderLinesFingerprint, type OrderItemLine } from '@/lib/econt/forward-order-match';
import { enrichOrdersWithVariantDetails } from '@/lib/enrich-order-item-variants';
import { runTrackingSync } from '@/lib/econt/sync-service';
import { shipmentOrderEmbed } from '@/lib/econt/supabase-relations';
import { computeOfficeDwellFields } from '@/lib/econt/forward-dwell';

const ORDER_JOIN = `orderid, status, createdat, deliverytype, econtoffice, total, subtotal,
  customers(firstname, lastname, telephone, email, city),
  order_items(productvariantid, quantity, price, products(name))`;

const SHIPMENT_DETAIL_SELECT = `id, order_id, shipment_number, normalized_delivery_status, raw_delivery_status,
  internal_forward_status, office_dwell_started_at, office_dwell_office_name, forward_manual_order_id,
  receiver_snapshot, sender_snapshot, collected_cod_amount, total_price, last_sync_at,
  ${shipmentOrderEmbed(ORDER_JOIN)}`;

const CONTACT_OUTCOMES = [
  'no_answer',
  'will_collect',
  'refused',
  'callback',
  'other',
] as const;

export type ContactOutcome = (typeof CONTACT_OUTCOMES)[number];

function parseInternalStatus(value: unknown): ForwardInternalStatus {
  const s = String(value ?? 'pending_contact');
  if ((FORWARD_INTERNAL_STATUSES as readonly string[]).includes(s)) return s as ForwardInternalStatus;
  return 'pending_contact';
}

export async function refreshForwardDwellForShipment(
  shipmentId: string,
  options?: { previousNormalized?: string | null }
): Promise<void> {
  const { data: row } = await supabaseAdmin
    .from('econt_shipments')
    .select(
      `id, normalized_delivery_status, office_dwell_started_at, office_dwell_office_name, receiver_snapshot, order_id, ${shipmentOrderEmbed('econtoffice')}` as '*'
    )
    .eq('id', shipmentId)
    .maybeSingle();

  if (!row) return;

  const order = Array.isArray(row.orders) ? row.orders[0] : row.orders;
  const orderEcontOffice =
    order && typeof order === 'object' ? (order as { econtoffice?: string }).econtoffice : null;

  const { data: events } = await supabaseAdmin
    .from('econt_tracking_events')
    .select('event_time, event_type, description, office, original_payload')
    .eq('shipment_id', shipmentId)
    .order('event_time', { ascending: true });

  const patch = computeOfficeDwellFields({
    normalizedStatus: row.normalized_delivery_status,
    previousNormalized: options?.previousNormalized ?? null,
    officeDwellStartedAt: row.office_dwell_started_at,
    officeDwellOfficeName: row.office_dwell_office_name,
    events: (events ?? []) as TrackingEventRow[],
    receiverSnapshot: row.receiver_snapshot,
    orderEcontOffice,
  });

  await supabaseAdmin
    .from('econt_shipments')
    .update({
      office_dwell_started_at: patch.office_dwell_started_at,
      office_dwell_office_name: patch.office_dwell_office_name,
      updated_at: new Date().toISOString(),
    })
    .eq('id', shipmentId);
}

export async function refreshForwardDwellForShipmentIds(ids: string[]): Promise<void> {
  const unique = [...new Set(ids.filter(Boolean))];
  for (const id of unique) {
    try {
      await refreshForwardDwellForShipment(id);
    } catch {
      /* ignore per-shipment failures */
    }
  }
}

function shipmentSearchHaystack(row: Record<string, unknown>): string {
  const order = Array.isArray(row.orders) ? row.orders[0] : row.orders;
  const customer =
    order && typeof order === 'object'
      ? (() => {
          const c = (order as { customers?: unknown }).customers;
          return Array.isArray(c) ? c[0] : c;
        })()
      : null;
  const parts = [
    String(row.shipment_number ?? ''),
    String(row.order_id ?? ''),
    customer && typeof customer === 'object'
      ? [
          (customer as { telephone?: string }).telephone,
          (customer as { firstname?: string }).firstname,
          (customer as { lastname?: string }).lastname,
        ]
          .filter(Boolean)
          .join(' ')
      : '',
  ];
  return parts.join(' ').toLowerCase();
}

export async function listForwardQueue(params: {
  page?: number;
  pageSize?: number;
  view?: 'eligible' | 'pipeline' | 'all';
  internalStatus?: string;
  search?: string;
}) {
  const page = Math.max(1, params.page ?? 1);
  const pageSize = Math.min(50, Math.max(5, params.pageSize ?? 20));
  const view = params.view ?? 'eligible';
  const threshold = forwardDwellThresholdHours();

  const since = new Date();
  since.setDate(since.getDate() - 120);

  const { data: rows, error } = await supabaseAdmin
    .from('econt_shipments')
    .select(
      `id, order_id, shipment_number, normalized_delivery_status, internal_forward_status,
       office_dwell_started_at, office_dwell_office_name, forward_manual_order_id, last_sync_at,
       collected_cod_amount, total_price, ${shipmentOrderEmbed(ORDER_JOIN)}` as '*'
    )
    .not('shipment_number', 'is', null)
    .gte('created_at', since.toISOString())
    .order('office_dwell_started_at', { ascending: true, nullsFirst: false })
    .limit(400);

  if (error) throw error;

  const search = params.search?.trim().toLowerCase() ?? '';
  const internalFilter = params.internalStatus?.trim();

  const enriched: Array<Record<string, unknown>> = [];

  for (const row of rows ?? []) {
    const dwellStart = row.office_dwell_started_at ? new Date(row.office_dwell_started_at) : null;
    const eligibility = isEligibleForForwardQueue({
      normalizedStatus: row.normalized_delivery_status,
      internalForwardStatus: row.internal_forward_status,
      dwellStartedAt: dwellStart,
      hasShipmentNumber: Boolean(row.shipment_number),
    });

    const internal = parseInternalStatus(row.internal_forward_status);
    const inPipeline =
      eligibility.eligible ||
      internal !== 'pending_contact' ||
      row.normalized_delivery_status === 'in_office';

    if (view === 'eligible' && !eligibility.eligible) continue;
    if (view === 'pipeline' && !inPipeline) continue;
    if (internalFilter && internal !== internalFilter) continue;
    if (search && !shipmentSearchHaystack(row as Record<string, unknown>).includes(search)) continue;

    enriched.push({
      ...row,
      dwellHours: eligibility.dwellHours ?? dwellHoursSince(dwellStart),
      forwardEligible: eligibility.eligible,
      forwardIneligibleReason: eligibility.reason,
      internalForwardStatus: internal,
    });
  }

  const total = enriched.length;
  const slice = enriched.slice((page - 1) * pageSize, page * pageSize);

  const shipmentIds = slice.map((r) => String(r.id));
  const contactCounts = await countContactsByShipment(shipmentIds);

  const items = slice.map((row) => ({
    ...row,
    contactAttempts: contactCounts.get(String(row.id)) ?? 0,
  }));

  return {
    items,
    total,
    page,
    pageSize,
    thresholdHours: threshold,
    enabled: forwardModuleEnabled(),
  };
}

async function countContactsByShipment(shipmentIds: string[]): Promise<Map<string, number>> {
  const map = new Map<string, number>();
  if (shipmentIds.length === 0) return map;
  const { data } = await supabaseAdmin
    .from('econt_forward_contact_logs')
    .select('shipment_id')
    .in('shipment_id', shipmentIds);
  for (const row of data ?? []) {
    const id = String(row.shipment_id);
    map.set(id, (map.get(id) ?? 0) + 1);
  }
  return map;
}

export async function getForwardStats() {
  const queue = await listForwardQueue({ view: 'pipeline', pageSize: 500, page: 1 });
  const items = queue.items as Array<Record<string, unknown>>;
  const eligible = items.filter((i) => Boolean(i.forwardEligible)).length;
  const byStatus: Record<string, number> = {};
  for (const item of items) {
    const key = String(item.internalForwardStatus ?? 'pending_contact');
    byStatus[key] = (byStatus[key] ?? 0) + 1;
  }
  const { data: syncRow } = await supabaseAdmin
    .from('econt_shipments')
    .select('last_sync_at')
    .not('last_sync_at', 'is', null)
    .order('last_sync_at', { ascending: false })
    .limit(1)
    .maybeSingle();

  return {
    eligible,
    pipelineTotal: items.length,
    byInternalStatus: byStatus,
    thresholdHours: forwardDwellThresholdHours(),
    enabled: forwardModuleEnabled(),
    lastTrackingSyncAt: syncRow?.last_sync_at ?? null,
  };
}

export async function getForwardShipmentDetail(shipmentId: string) {
  const { data: shipment, error } = await supabaseAdmin
    .from('econt_shipments')
    .select(SHIPMENT_DETAIL_SELECT as '*')
    .eq('id', shipmentId)
    .maybeSingle();

  if (error) throw error;
  if (!shipment) return null;

  const orders = shipment.orders ? [shipment.orders].flat() : [];
  if (orders.length) {
    await enrichOrdersWithVariantDetails(supabaseAdmin, orders as Record<string, unknown>[]);
  }

  const { data: contacts } = await supabaseAdmin
    .from('econt_forward_contact_logs')
    .select('*')
    .eq('shipment_id', shipmentId)
    .order('contacted_at', { ascending: false });

  const { data: events } = await supabaseAdmin
    .from('econt_tracking_events')
    .select('event_time, event_type, description, office, city')
    .eq('shipment_id', shipmentId)
    .order('event_time', { ascending: false })
    .limit(30);

  const dwellStart = shipment.office_dwell_started_at ? new Date(shipment.office_dwell_started_at) : null;
  const eligibility = isEligibleForForwardQueue({
    normalizedStatus: shipment.normalized_delivery_status,
    internalForwardStatus: shipment.internal_forward_status,
    dwellStartedAt: dwellStart,
    hasShipmentNumber: Boolean(shipment.shipment_number),
  });

  return {
    shipment: {
      ...shipment,
      dwellHours: eligibility.dwellHours ?? dwellHoursSince(dwellStart),
      forwardEligible: eligibility.eligible,
      internalForwardStatus: parseInternalStatus(shipment.internal_forward_status),
    },
    contacts: contacts ?? [],
    trackingEvents: events ?? [],
  };
}

const OUTCOME_TO_STATUS: Partial<Record<ContactOutcome, ForwardInternalStatus>> = {
  no_answer: 'no_answer',
  will_collect: 'will_collect',
  refused: 'refused',
};

export async function addForwardContactLog(params: {
  shipmentId: string;
  adminId?: string | null;
  outcome: string;
  note?: string | null;
  callbackAt?: string | null;
}) {
  const outcome = String(params.outcome ?? '').trim() as ContactOutcome;
  if (!CONTACT_OUTCOMES.includes(outcome)) {
    throw new Error('INVALID_OUTCOME');
  }

  const { data: log, error } = await supabaseAdmin
    .from('econt_forward_contact_logs')
    .insert({
      shipment_id: params.shipmentId,
      admin_id: params.adminId ?? null,
      outcome,
      note: params.note?.trim() || null,
      callback_at: params.callbackAt ?? null,
    })
    .select('*')
    .single();

  if (error) throw error;

  const nextStatus = OUTCOME_TO_STATUS[outcome];
  if (nextStatus) {
    await supabaseAdmin
      .from('econt_shipments')
      .update({ internal_forward_status: nextStatus, updated_at: new Date().toISOString() })
      .eq('id', params.shipmentId);
  }

  return log;
}

export async function patchForwardInternalStatus(shipmentId: string, status: string) {
  const next = parseInternalStatus(status);
  if (!FORWARD_INTERNAL_STATUSES.includes(next)) throw new Error('INVALID_STATUS');
  const { data, error } = await supabaseAdmin
    .from('econt_shipments')
    .update({ internal_forward_status: next, updated_at: new Date().toISOString() })
    .eq('id', shipmentId)
    .select('id, internal_forward_status')
    .single();
  if (error) throw error;
  return data;
}

export async function mapForwardManualOrder(shipmentId: string, orderId: string) {
  const { data: order } = await supabaseAdmin.from('orders').select('orderid').eq('orderid', orderId).maybeSingle();
  if (!order) throw new Error('ORDER_NOT_FOUND');

  const { data, error } = await supabaseAdmin
    .from('econt_shipments')
    .update({ forward_manual_order_id: orderId, updated_at: new Date().toISOString() })
    .eq('id', shipmentId)
    .select('id, forward_manual_order_id')
    .single();
  if (error) throw error;
  return data;
}

export async function matchOrdersForForwardShipment(shipmentId: string) {
  const detail = await getForwardShipmentDetail(shipmentId);
  if (!detail?.shipment) return { matches: [], sourceFingerprint: '' };

  const shipment = detail.shipment as Record<string, unknown>;
  const order = Array.isArray(shipment.orders) ? shipment.orders[0] : shipment.orders;
  const items =
    order && typeof order === 'object'
      ? ((order as { order_items?: OrderItemLine[] }).order_items ?? [])
      : [];
  const sourceFp = orderLinesFingerprint(items as OrderItemLine[]);
  const sourceOrderId = String(shipment.order_id ?? '');

  if (!sourceFp) return { matches: [], sourceFingerprint: '' };

  const since = new Date();
  since.setDate(since.getDate() - 90);

  const { data: orders } = await supabaseAdmin
    .from('orders')
    .select(`orderid, status, createdat, total, order_items(productvariantid, quantity)`)
    .gte('createdat', since.toISOString())
    .neq('orderid', sourceOrderId)
    .order('createdat', { ascending: false })
    .limit(200);

  const matches: Array<{ orderid: string; status: string; createdat: string; total: number | null }> = [];
  for (const row of orders ?? []) {
    const fp = orderLinesFingerprint((row.order_items ?? []) as OrderItemLine[]);
    if (fp && fp === sourceFp) {
      matches.push({
        orderid: row.orderid,
        status: row.status,
        createdat: row.createdat,
        total: row.total === null || row.total === undefined ? null : Number(row.total),
      });
    }
    if (matches.length >= 15) break;
  }

  return { matches, sourceFingerprint: sourceFp };
}

export async function runForwardSync(adminShipmentIds?: string[]) {
  return runTrackingSync({
    shipmentIds: adminShipmentIds?.length ? adminShipmentIds : null,
    onlyDue: !adminShipmentIds?.length,
    limit: 60,
  });
}

export async function createForwardOperationDraft(params: {
  sourceShipmentId: string;
  targetOrderId?: string | null;
  mode?: 'new_customer' | 'existing_order';
  adminId?: string | null;
}) {
  const { data: shipment } = await supabaseAdmin
    .from('econt_shipments')
    .select('id, order_id, active_forward_operation_id, receiver_snapshot')
    .eq('id', params.sourceShipmentId)
    .maybeSingle();

  if (!shipment) throw new Error('SHIPMENT_NOT_FOUND');
  if (shipment.active_forward_operation_id) throw new Error('FORWARD_IN_PROGRESS');

  const { data: op, error } = await supabaseAdmin
    .from('econt_shipment_forward_operations')
    .insert({
      source_shipment_id: params.sourceShipmentId,
      source_order_id: shipment.order_id,
      target_order_id: params.targetOrderId ?? null,
      mode: params.mode ?? 'new_customer',
      receiver_snapshot: shipment.receiver_snapshot ?? {},
      created_by: params.adminId ?? null,
      internal_status: 'draft',
    })
    .select('*')
    .single();

  if (error) throw error;

  await supabaseAdmin
    .from('econt_shipments')
    .update({
      active_forward_operation_id: op.id,
      internal_forward_status: 'ready_for_forwarding',
      updated_at: new Date().toISOString(),
    })
    .eq('id', params.sourceShipmentId);

  return op;
}

export { CONTACT_OUTCOMES, FORWARD_INTERNAL_STATUSES };