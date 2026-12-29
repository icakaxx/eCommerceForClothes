import 'server-only';

import { supabaseAdmin } from '@/lib/supabase/admin';
import { shipmentOrderEmbed } from '@/lib/econt/supabase-relations';
import {
  dwellHoursSince,
  isEligibleForForwardQueue,
} from '@/lib/econt/forward-dwell';
import { FORWARD_INTERNAL_STATUSES, type ForwardInternalStatus } from '@/lib/econt/forward-config';
import { businessDwellDaysSince } from '@/lib/sms/business-calendar';
import { getIndicatorsForShipments } from '@/lib/sms/indicators';
import { deriveNextSmsPreview } from '@/lib/sms/next-milestone-preview';
import { getSmsSettings } from '@/lib/sms/settings';
import { enrichOrdersWithVariantDetails } from '@/lib/enrich-order-item-variants';
import {
  batchFirstImagesByVariantAndProduct,
  resolveItemImageUrl,
} from '@/lib/admin/order-item-images';
import { formatOrderItemForAdmin } from '@/lib/admin/format-order-lines';

const ORDER_JOIN = `orderid, status, createdat, deliverytype, econtoffice, total,
  customers(firstname, lastname, telephone, email, city),
  order_items(productvariantid, productid, quantity, price, products(name))`;

export type InOfficeBucket = 'day0' | 'day1' | 'day2' | 'day3' | 'over3' | 'incomplete';

export type InOfficeFilter =
  | 'all'
  | 'day0'
  | 'day1'
  | 'day2'
  | 'day3'
  | 'over3'
  | 'incomplete'
  | 'no_sms'
  | 'failed_sms'
  | 'pending_sms'
  | 'paused'
  | 'needs_call';

function parseInternalStatus(value: unknown): ForwardInternalStatus {
  const s = String(value ?? 'pending_contact');
  if ((FORWARD_INTERNAL_STATUSES as readonly string[]).includes(s)) return s as ForwardInternalStatus;
  return 'pending_contact';
}

function classifyBucket(businessDays: number | null): InOfficeBucket | 'incomplete' {
  if (businessDays === null) return 'incomplete';
  if (businessDays === 0) return 'day0';
  if (businessDays === 1) return 'day1';
  if (businessDays === 2) return 'day2';
  if (businessDays === 3) return 'day3';
  return 'over3';
}

function searchHaystack(row: Record<string, unknown>): string {
  const order = Array.isArray(row.orders) ? row.orders[0] : row.orders;
  const customer =
    order && typeof order === 'object'
      ? (() => {
          const c = (order as { customers?: unknown }).customers;
          return Array.isArray(c) ? c[0] : c;
        })()
      : null;
  const items =
    order && typeof order === 'object'
      ? ((order as { order_items?: unknown[] }).order_items ?? [])
      : [];
  const productNames = items
    .map((it) => {
      if (!it || typeof it !== 'object') return '';
      const p = (it as { products?: { name?: string } | { name?: string }[] }).products;
      if (Array.isArray(p)) return p[0]?.name ?? '';
      return p?.name ?? '';
    })
    .join(' ');

  const parts = [
    String(row.shipment_number ?? ''),
    String(row.order_id ?? ''),
    String(row.office_dwell_office_name ?? ''),
    productNames,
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

type RawRow = Record<string, unknown> & {
  id: string;
  shipment_number: string | null;
  order_id: string | null;
  office_dwell_started_at: string | null;
  office_dwell_office_name: string | null;
  normalized_delivery_status: string | null;
  raw_delivery_status: string | null;
  internal_forward_status: string | null;
  collected_cod_amount: number | null;
  last_sync_at: string | null;
  orders?: unknown;
};

async function batchContactMeta(shipmentIds: string[]) {
  const countMap = new Map<string, number>();
  const latestMap = new Map<string, { outcome: string; contacted_at: string; note: string | null }>();
  if (!shipmentIds.length) return { countMap, latestMap };

  const { data } = await supabaseAdmin
    .from('econt_forward_contact_logs')
    .select('shipment_id, outcome, contacted_at, note')
    .in('shipment_id', shipmentIds)
    .order('contacted_at', { ascending: false });

  for (const row of data ?? []) {
    const sid = String(row.shipment_id);
    countMap.set(sid, (countMap.get(sid) ?? 0) + 1);
    if (!latestMap.has(sid)) {
      latestMap.set(sid, {
        outcome: String(row.outcome ?? ''),
        contacted_at: String(row.contacted_at ?? ''),
        note: row.note ? String(row.note) : null,
      });
    }
  }
  return { countMap, latestMap };
}

export type InOfficeSummary = {
  total: number;
  day0: number;
  day1: number;
  day2: number;
  day3: number;
  over3: number;
  incomplete: number;
  totalOutstandingCod: number;
  failedOrPendingSms: number;
};

function buildSummary(rows: Array<{ bucket: InOfficeBucket | 'incomplete'; cod: number; smsFlags: { failed: boolean; queued: boolean } }>): InOfficeSummary {
  const summary: InOfficeSummary = {
    total: rows.length,
    day0: 0,
    day1: 0,
    day2: 0,
    day3: 0,
    over3: 0,
    incomplete: 0,
    totalOutstandingCod: 0,
    failedOrPendingSms: 0,
  };
  for (const r of rows) {
    summary.totalOutstandingCod += r.cod;
    if (r.smsFlags.failed || r.smsFlags.queued) summary.failedOrPendingSms += 1;
    if (r.bucket === 'incomplete') summary.incomplete += 1;
    else summary[r.bucket] += 1;
  }
  return summary;
}

export async function summarizePendingTrackingSync(params?: { days?: number }) {
  const days = params?.days ?? 7;
  const since = new Date();
  since.setDate(since.getDate() - days);
  const { data, count, error } = await supabaseAdmin
    .from('econt_shipments')
    .select('id, shipment_number, normalized_delivery_status, raw_delivery_status, last_sync_at, created_at', {
      count: 'exact',
    })
    .not('shipment_number', 'is', null)
    .gte('created_at', since.toISOString())
    .neq('normalized_delivery_status', 'in_office')
    .neq('normalized_delivery_status', 'delivered')
    .neq('normalized_delivery_status', 'returned')
    .neq('normalized_delivery_status', 'cancelled')
    .order('created_at', { ascending: false })
    .limit(8);

  if (error) throw error;

  const staleCutoff = Date.now() - 2 * 60 * 60 * 1000;
  const stale =
    (data ?? []).filter((r) => {
      const ts = r.last_sync_at ? new Date(String(r.last_sync_at)).getTime() : 0;
      return !ts || ts < staleCutoff;
    }).length;

  return {
    pendingCount: count ?? 0,
    staleSample: (data ?? []).map((r) => ({
      shipmentNumber: r.shipment_number,
      status: r.normalized_delivery_status,
      rawStatus: r.raw_delivery_status,
      lastSyncAt: r.last_sync_at,
      createdAt: r.created_at,
    })),
    staleAmongSample: stale,
  };
}

export async function listInOfficeShipments(params: {
  page?: number;
  pageSize?: number;
  filter?: InOfficeFilter;
  search?: string;
  separateIncomplete?: boolean;
}) {
  const page = Math.max(1, params.page ?? 1);
  const pageSize = Math.min(50, Math.max(10, params.pageSize ?? 20));
  const filter = params.filter ?? 'all';
  const search = params.search?.trim().toLowerCase() ?? '';
  const now = new Date();
  const settings = await getSmsSettings();
  const holidays = settings.holiday_dates;

  const { data: rows, error } = await supabaseAdmin
    .from('econt_shipments')
    .select(
      `id, order_id, shipment_number, normalized_delivery_status, raw_delivery_status,
       internal_forward_status, office_dwell_started_at, office_dwell_office_name,
       forward_manual_order_id, collected_cod_amount, total_price, last_sync_at,
       ${shipmentOrderEmbed(ORDER_JOIN)}` as '*'
    )
    .eq('normalized_delivery_status', 'in_office')
    .not('shipment_number', 'is', null)
    .order('office_dwell_started_at', { ascending: true, nullsFirst: true });

  if (error) throw error;

  const allIds = (rows ?? []).map((r) => String(r.id));
  const indicatorMap = await getIndicatorsForShipments(allIds);

  const annotated: Array<{
    row: RawRow;
    bucket: InOfficeBucket | 'incomplete';
    businessDwellDays: number | null;
    elapsedHours: number | null;
    searchText: string;
    internal: ForwardInternalStatus;
    forwardEligible: boolean;
    indicators: (typeof indicatorMap)[string];
  }> = [];

  for (const row of rows ?? []) {
    const r = row as RawRow;
    const dwellStart = r.office_dwell_started_at ? new Date(r.office_dwell_started_at) : null;
    const businessDwellDays = r.office_dwell_started_at
      ? businessDwellDaysSince(String(r.office_dwell_started_at), now, holidays)
      : null;
    const bucket = classifyBucket(businessDwellDays);
    const internal = parseInternalStatus(r.internal_forward_status);
    const eligibility = isEligibleForForwardQueue({
      normalizedStatus: r.normalized_delivery_status,
      internalForwardStatus: r.internal_forward_status,
      dwellStartedAt: dwellStart,
      hasShipmentNumber: Boolean(r.shipment_number),
    });
    const indicators = indicatorMap[String(r.id)] ?? {
      shipmentId: String(r.id),
      sentCount: 0,
      hasFailed: false,
      hasQueued: false,
      milestones: {},
    };

    annotated.push({
      row: r,
      bucket,
      businessDwellDays,
      elapsedHours: dwellHoursSince(dwellStart),
      searchText: searchHaystack(r as Record<string, unknown>),
      internal,
      forwardEligible: eligibility.eligible,
      indicators,
    });
  }

  const summary = buildSummary(
    annotated.map((a) => ({
      bucket: a.bucket,
      cod: Math.max(0, Number(a.row.collected_cod_amount ?? 0)),
      smsFlags: { failed: a.indicators.hasFailed, queued: a.indicators.hasQueued },
    }))
  );

  const matchesFilter = (a: (typeof annotated)[number]) => {
    if (search && !a.searchText.includes(search)) return false;
    const paused =
      a.indicators.remindersPausedUntil && new Date(a.indicators.remindersPausedUntil) > now;
    switch (filter) {
      case 'all':
        return true;
      case 'day0':
        return a.bucket === 'day0';
      case 'day1':
        return a.bucket === 'day1';
      case 'day2':
        return a.bucket === 'day2';
      case 'day3':
        return a.bucket === 'day3';
      case 'over3':
        return a.bucket === 'over3';
      case 'incomplete':
        return a.bucket === 'incomplete';
      case 'no_sms':
        return a.indicators.sentCount === 0;
      case 'failed_sms':
        return a.indicators.hasFailed;
      case 'pending_sms':
        return a.indicators.hasQueued;
      case 'paused':
        return Boolean(paused);
      case 'needs_call':
        return a.internal === 'pending_contact' || a.internal === 'no_answer';
      default:
        return true;
    }
  };

  const incomplete = annotated.filter((a) => a.bucket === 'incomplete');
  let listSource = annotated.filter(matchesFilter);
  if (filter !== 'incomplete' && params.separateIncomplete !== false) {
    listSource = listSource.filter((a) => a.bucket !== 'incomplete');
  }

  const total = listSource.length;
  const slice = listSource.slice((page - 1) * pageSize, page * pageSize);

  const shipmentIds = slice.map((s) => String(s.row.id));
  const { countMap, latestMap } = await batchContactMeta(shipmentIds);

  const ordersForEnrich = slice
    .map((s) => {
      const order = Array.isArray(s.row.orders) ? s.row.orders[0] : s.row.orders;
      return order && typeof order === 'object' ? (order as Record<string, unknown>) : null;
    })
    .filter(Boolean) as Record<string, unknown>[];
  await enrichOrdersWithVariantDetails(supabaseAdmin, ordersForEnrich);

  const variantIds = new Set<string>();
  const productIds = new Set<string>();
  for (const order of ordersForEnrich) {
    for (const item of (order.order_items as Record<string, unknown>[]) ?? []) {
      if (item.productvariantid) variantIds.add(String(item.productvariantid));
      if (item.productid) productIds.add(String(item.productid));
    }
  }
  const imageMaps = await batchFirstImagesByVariantAndProduct(
    supabaseAdmin,
    [...variantIds],
    [...productIds]
  );

  const items = slice.map((a) => {
    const order = Array.isArray(a.row.orders) ? a.row.orders[0] : a.row.orders;
    const custRaw =
      order && typeof order === 'object'
        ? (() => {
            const c = (order as { customers?: unknown }).customers;
            return Array.isArray(c) ? c[0] : c;
          })()
        : null;
    const customer =
      custRaw && typeof custRaw === 'object'
        ? {
            name: `${(custRaw as { firstname?: string }).firstname ?? ''} ${(custRaw as { lastname?: string }).lastname ?? ''}`.trim(),
            phone: (custRaw as { telephone?: string }).telephone ?? null,
          }
        : { name: '', phone: null };

    const lines =
      order && typeof order === 'object'
        ? ((order as { order_items?: Record<string, unknown>[] }).order_items ?? []).map((it) => {
            const formatted = formatOrderItemForAdmin(it);
            return {
              ...formatted,
              imageUrl: resolveItemImageUrl(
                {
                  productvariantid: it.productvariantid as string | null,
                  productid: it.productid as string | null,
                },
                imageMaps
              ),
            };
          })
        : [];

    const nextSms = deriveNextSmsPreview({
      milestones: a.indicators.milestones,
      remindersPausedUntil: a.indicators.remindersPausedUntil ?? null,
      sendWindowStart: settings.send_window_start,
      sendWindowEnd: settings.send_window_end,
      reminderTime: settings.reminder_time,
    });

    const latestContact = latestMap.get(String(a.row.id));

    return {
      id: String(a.row.id),
      shipmentNumber: a.row.shipment_number,
      orderId: a.row.order_id,
      customer,
      officeName: a.row.office_dwell_office_name,
      lines,
      codAmount: Number(a.row.collected_cod_amount ?? 0),
      econtStatus: a.row.normalized_delivery_status,
      econtStatusRaw: a.row.raw_delivery_status,
      internalStatus: a.internal,
      officeArrivalAt: a.row.office_dwell_started_at,
      elapsedHours: a.elapsedHours,
      businessDwellDays: a.businessDwellDays,
      bucket: a.bucket,
      lastSyncAt: a.row.last_sync_at,
      forwardEligible: a.forwardEligible,
      sms: a.indicators,
      nextSms,
      contactAttempts: countMap.get(String(a.row.id)) ?? 0,
      latestContact: latestContact ?? null,
    };
  });

  return {
    summary,
    incompleteShipments:
      params.separateIncomplete === false || filter === 'incomplete'
        ? []
        : incomplete.slice(0, 50).map((a) => ({
            id: String(a.row.id),
            shipmentNumber: a.row.shipment_number,
            orderId: a.row.order_id,
            lastSyncAt: a.row.last_sync_at,
            reason: 'Липсва офисен престой (непълен tracking)',
          })),
    items,
    total,
    page,
    pageSize,
    lastTrackingSyncAt:
      rows?.reduce((max, r) => {
        const t = r.last_sync_at ? String(r.last_sync_at) : '';
        return t > max ? t : max;
      }, '') || null,
    pendingTracking: await summarizePendingTrackingSync({ days: 7 }),
  };
}