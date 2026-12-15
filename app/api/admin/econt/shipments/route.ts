export const runtime = 'nodejs';

import { NextRequest, NextResponse } from 'next/server';
import { withAdminAuth, structuredAdminErrorResponse } from '@/lib/admin-api-auth';
import { supabaseAdmin } from '@/lib/supabase/admin';
import { computeCodForOrder } from '@/lib/econt/shipment-service';
import { buildProductGroups } from '@/lib/econt/tracking-product-groups';
import { getEcontRuntimeEnv } from '@/lib/econt/config';
import {
  fetchShipmentQueueProductNames,
  fetchShipmentQueueProductTypes,
  fetchShipmentQueueSizes,
  orderIdsForProductName,
  orderIdsForProductTypeName,
  orderIdsForSizeValue,
} from '@/lib/econt/shipment-product-filter';
import { enrichOrdersWithVariantDetails } from '@/lib/enrich-order-item-variants';
import { orderIdsMatchingShipmentSearch } from '@/lib/econt/shipment-queue-search';

function labelState(shipment: Record<string, unknown> | null | undefined) {
  if (!shipment) return 'without_label';
  if (shipment.shipment_number) return 'created';
  if (shipment.creation_state === 'failed' || shipment.creation_state === 'uncertain') return 'error';
  if (shipment.validation_state === 'valid') return 'ready';
  if (shipment.validation_state === 'error') return 'validation_error';
  return 'draft';
}

function passesLabelFilter(state: string, filter: string): boolean {
  if (filter === 'all') return true;
  if (filter === 'without_label') return state === 'without_label' || state === 'draft';
  if (filter === 'ready') return state === 'ready';
  if (filter === 'validation_error') return state === 'validation_error';
  if (filter === 'created') return state === 'created';
  if (filter === 'errors') return state === 'error';
  return true;
}

function listWindowStart(days: number, dateFrom?: string | null): string {
  if (dateFrom) return dateFrom;
  const start = new Date();
  start.setDate(start.getDate() - days);
  start.setHours(0, 0, 0, 0);
  return start.toISOString();
}

const ORDER_ITEMS_SELECT = `quantity, price, productvariantid,
           products(name, product_types!products_producttypeid_fkey(name)),
           product_variants(
             product_variant_property_values(
               value,
               properties(name)
             )
           )`;

const ORDER_DETAIL_SELECT = `orderid, status, createdat, deliverytype, econtoffice, deliverynotes,
         deliverystreet, deliverystreetnumber, subtotal, deliverycost, total, discountamount,
         customers(firstname, lastname, telephone, email, city),
         order_items(
           ${ORDER_ITEMS_SELECT.replace('productvariantid,', 'productvariantid, selected_size,')}
         )`;

const ORDER_DETAIL_SELECT_FALLBACK = `orderid, status, createdat, deliverytype, econtoffice, deliverynotes,
         deliverystreet, deliverystreetnumber, subtotal, deliverycost, total, discountamount,
         customers(firstname, lastname, telephone, email, city),
         order_items(${ORDER_ITEMS_SELECT})`;

async function fetchOrdersByIds(orderIds: string[]): Promise<{
  data: Record<string, unknown>[] | null;
  error: { message?: string; code?: string } | null;
}> {
  const first = await supabaseAdmin.from('orders').select(ORDER_DETAIL_SELECT).in('orderid', orderIds);
  const result =
    first.error &&
    /selected_size/i.test(String(first.error.message ?? '')) &&
    (first.error as { code?: string }).code === '42703'
      ? await supabaseAdmin.from('orders').select(ORDER_DETAIL_SELECT_FALLBACK).in('orderid', orderIds)
      : first;

  return {
    data: Array.isArray(result.data) ? (result.data as Record<string, unknown>[]) : null,
    error: result.error,
  };
}

export async function GET(request: NextRequest) {
  return withAdminAuth(request, async () => {
    const sp = request.nextUrl.searchParams;
    const page = Math.max(1, Number(sp.get('page') ?? 1));
    const pageSize = Math.min(50, Math.max(5, Number(sp.get('pageSize') ?? 20)));
    const filter = sp.get('filter') ?? 'all';
    const view = sp.get('view') ?? 'orders';
    const q = sp.get('q')?.trim() ?? '';
    const product = sp.get('product')?.trim() ?? '';
    const productType = sp.get('productType')?.trim() ?? '';
    const size = sp.get('size')?.trim() ?? '';
    const dateFrom = sp.get('dateFrom');
    const dateTo = sp.get('dateTo');

    const days = Math.min(60, Math.max(1, Number(sp.get('days') ?? 7)));
    const windowStart = listWindowStart(days, dateFrom);

    if (view === 'products') {
      const { data: shipmentsWithNumbers } = await supabaseAdmin
        .from('econt_shipments')
        .select('id, order_id, shipment_number, raw_delivery_status, normalized_delivery_status, created_at')
        .not('shipment_number', 'is', null)
        .gte('created_at', windowStart)
        .order('updated_at', { ascending: false })
        .limit(400);
      const orderIds = [...new Set((shipmentsWithNumbers ?? []).map((row) => row.order_id).filter(Boolean))] as string[];
      let orders: Record<string, unknown>[] = [];
      if (orderIds.length) {
        const { data } = await supabaseAdmin
          .from('orders')
          .select(
            `orderid, order_items(
              quantity, price, productvariantid, selected_size,
              products(name, product_types!products_producttypeid_fkey(name)),
              product_variants(product_variant_property_values(value, properties(name)))
            )`
          )
          .in('orderid', orderIds);
        orders = data ?? [];
        await enrichOrdersWithVariantDetails(supabaseAdmin, orders);
      }
      const shipmentByOrder = new Map((shipmentsWithNumbers ?? []).map((s) => [s.order_id, s]));
      const productLinks = orders
        .map((order) => {
          const shipment = shipmentByOrder.get(String(order.orderid));
          if (!shipment) return null;
          return {
            orderId: String(order.orderid),
            shipmentNumber: shipment.shipment_number ? String(shipment.shipment_number) : null,
            status: shipment.raw_delivery_status ? String(shipment.raw_delivery_status) : String(shipment.normalized_delivery_status ?? ''),
            storedId: String(shipment.id),
          };
        })
        .filter(Boolean) as Array<{
        orderId: string;
        shipmentNumber: string | null;
        status: string | null;
        storedId: string | null;
      }>;
      const productItems = orders.flatMap((order) =>
        ((order.order_items as Array<Record<string, unknown>> | undefined) ?? []).map((item) => ({
          ...item,
          orderid: String(order.orderid),
        }))
      );
      const productGroups = buildProductGroups(productItems, productLinks);
      return NextResponse.json({
        success: true,
        environment: getEcontRuntimeEnv(),
        productGroups,
        total: productGroups.length,
      });
    }

    const [productNames, productTypeNames, sizeNames] = await Promise.all([
      fetchShipmentQueueProductNames(supabaseAdmin, { windowStart }),
      fetchShipmentQueueProductTypes(supabaseAdmin, { windowStart }),
      fetchShipmentQueueSizes(supabaseAdmin, { windowStart }),
    ]);

    let idQuery = supabaseAdmin
      .from('orders')
      .select('orderid, createdat')
      .gte('createdat', windowStart)
      .order('createdat', { ascending: false })
      .limit(3000);

    if (dateTo) idQuery = idQuery.lte('createdat', `${dateTo}T23:59:59`);

    if (q) {
      const searchOrderIds = await orderIdsMatchingShipmentSearch(supabaseAdmin, q, windowStart, dateTo);
      if (!searchOrderIds.length) {
        return NextResponse.json({
          success: true,
          environment: getEcontRuntimeEnv(),
          summary: {
            withoutLabel: 0,
            pendingValidation: 0,
            readyToCreate: 0,
            created: 0,
            errors: 0,
          },
          latestCreated: null,
          page,
          pageSize,
          total: 0,
          totalPages: 0,
          days,
          windowStart,
          rows: [],
          productNames,
          productTypeNames,
          sizeNames,
          productFilter: product || null,
          productTypeFilter: productType || null,
          sizeFilter: size || null,
          searchQuery: q,
        });
      }
      idQuery = idQuery.in('orderid', searchOrderIds);
    }

    const stockFilterActive = productType || product || size;
    if (stockFilterActive) {
      const filterSets: string[][] = [];
      if (productType) {
        filterSets.push(await orderIdsForProductTypeName(supabaseAdmin, productType));
      }
      if (product) {
        filterSets.push(await orderIdsForProductName(supabaseAdmin, product));
      }
      if (size) {
        filterSets.push(await orderIdsForSizeValue(supabaseAdmin, size, { windowStart }));
      }

      let matchingOrderIds = filterSets[0] ?? [];
      for (let i = 1; i < filterSets.length; i++) {
        const allowed = new Set(filterSets[i]);
        matchingOrderIds = matchingOrderIds.filter((id) => allowed.has(id));
      }

      if (matchingOrderIds.length === 0) {
        return NextResponse.json({
          success: true,
          environment: getEcontRuntimeEnv(),
          summary: {
            withoutLabel: 0,
            pendingValidation: 0,
            readyToCreate: 0,
            created: 0,
            errors: 0,
          },
          latestCreated: null,
          page,
          pageSize,
          total: 0,
          totalPages: 0,
          days,
          windowStart,
          rows: [],
          productNames,
          productTypeNames,
          sizeNames,
          productFilter: product || null,
          productTypeFilter: productType || null,
          sizeFilter: size || null,
        });
      }
      idQuery = idQuery.in('orderid', matchingOrderIds);
    }

    const { data: orderIdRows, error: idError } = await idQuery;
    if (idError) {
      return structuredAdminErrorResponse({
        code: 'DB_ERROR',
        title: 'Грешка при зареждане',
        message: 'Не успяхме да заредим поръчките.',
        retryable: true,
        status: 500,
      });
    }

    const orderedIds = ((orderIdRows ?? []) as Array<{ orderid: string | number }>).map((row) =>
      String(row.orderid)
    );
    const { data: shipmentsForWindow } = await supabaseAdmin
      .from('econt_shipments')
      .select('*')
      .in('order_id', orderedIds.length ? orderedIds : ['__none__']);

    const shipmentByOrder = new Map((shipmentsForWindow ?? []).map((s) => [s.order_id, s]));

    const filteredIds = orderedIds.filter((orderId) => {
      const shipment = shipmentByOrder.get(orderId) ?? null;
      return passesLabelFilter(labelState(shipment), filter);
    });

    const total = filteredIds.length;
    const totalPages = total ? Math.ceil(total / pageSize) : 0;
    const from = (page - 1) * pageSize;
    const pageIds = filteredIds.slice(from, from + pageSize);

    let orders: Record<string, unknown>[] = [];
    if (pageIds.length) {
        const { data: orderRows, error: orderError } = await fetchOrdersByIds(pageIds);
      if (orderError) {
        return structuredAdminErrorResponse({
          code: 'DB_ERROR',
          title: 'Грешка при зареждане',
          message: 'Не успяхме да заредим детайлите на поръчките.',
          retryable: true,
          status: 500,
        });
      }
      const byId = new Map((orderRows ?? []).map((order) => [String(order.orderid), order]));
      orders = pageIds.map((id) => byId.get(id)).filter(Boolean) as Record<string, unknown>[];
      await enrichOrdersWithVariantDetails(supabaseAdmin, orders);
    }

  const rows = orders.map((order) => {
      const orderId = String(order.orderid);
      const shipment = shipmentByOrder.get(orderId) ?? null;
      const cod = shipment?.expected_cod_amount ?? computeCodForOrder(order);
      return {
        order,
        shipment,
        labelState: labelState(shipment),
        codAmount: cod,
      };
    });

    const { data: allShipments } = await supabaseAdmin.from('econt_shipments').select('creation_state, validation_state, shipment_number');
    const summary = {
      withoutLabel: (allShipments ?? []).filter((s) => !s.shipment_number && s.creation_state === 'draft').length,
      pendingValidation: (allShipments ?? []).filter((s) => !s.shipment_number && s.validation_state !== 'valid').length,
      readyToCreate: (allShipments ?? []).filter((s) => !s.shipment_number && s.validation_state === 'valid').length,
      created: (allShipments ?? []).filter((s) => s.shipment_number).length,
      errors: (allShipments ?? []).filter((s) => s.creation_state === 'failed' || s.creation_state === 'uncertain').length,
    };

    const { data: latestAudit } = await supabaseAdmin
      .from('econt_shipment_audit_logs')
      .select('shipment_id, order_id, created_at')
      .eq('operation', 'create')
      .eq('result', 'success')
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle();

    let latestCreated: {
      shipmentId: string;
      orderId: string | null;
      shipmentNumber: string | null;
      createdAt: string;
    } | null = null;

    if (latestAudit?.shipment_id) {
      const { data: latestShipment } = await supabaseAdmin
        .from('econt_shipments')
        .select('id, order_id, shipment_number')
        .eq('id', latestAudit.shipment_id)
        .maybeSingle();
      if (latestShipment?.shipment_number) {
        latestCreated = {
          shipmentId: latestShipment.id,
          orderId: latestShipment.order_id ?? latestAudit.order_id ?? null,
          shipmentNumber: latestShipment.shipment_number,
          createdAt: latestAudit.created_at,
        };
      }
    }

    if (!latestCreated) {
      const { data: fallback } = await supabaseAdmin
        .from('econt_shipments')
        .select('id, order_id, shipment_number, updated_at')
        .not('shipment_number', 'is', null)
        .order('updated_at', { ascending: false })
        .limit(1)
        .maybeSingle();
      if (fallback?.shipment_number) {
        latestCreated = {
          shipmentId: fallback.id,
          orderId: fallback.order_id ?? null,
          shipmentNumber: fallback.shipment_number,
          createdAt: fallback.updated_at,
        };
      }
    }

    return NextResponse.json({
      success: true,
      environment: getEcontRuntimeEnv(),
      summary,
      latestCreated,
      page,
      pageSize,
      total,
      totalPages,
      days,
      windowStart,
      rows,
      productNames,
      productTypeNames,
      sizeNames,
      productFilter: product || null,
      productTypeFilter: productType || null,
      sizeFilter: size || null,
    });
  });
}

export async function POST(request: NextRequest) {
  return withAdminAuth(request, async () => {
    const body = await request.json();
    const orderId = String(body.orderId ?? '');
    if (!orderId) {
      return structuredAdminErrorResponse({
        code: 'VALIDATION_FAILED',
        title: 'Липсва поръчка',
        message: 'Изберете поръчка.',
        retryable: false,
        status: 400,
      });
    }
    const { ensureDraftShipment } = await import('@/lib/econt/shipment-service');
    try {
      const shipment = await ensureDraftShipment(orderId);
      return NextResponse.json({ success: true, shipment });
    } catch (err) {
      const { toStructuredError } = await import('@/lib/econt/errors');
      const e = toStructuredError(err);
      return structuredAdminErrorResponse({
        code: e.code,
        field: e.field,
        title: e.title,
        message: e.message,
        suggestion: e.suggestion,
        retryable: e.retryable,
        status: e.httpStatus,
      });
    }
  });
}
