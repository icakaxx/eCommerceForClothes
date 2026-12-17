export const runtime = 'nodejs';

import { NextRequest, NextResponse } from 'next/server';
import { withAdminAuth, structuredAdminErrorResponse } from '@/lib/admin-api-auth';
import { supabaseAdmin } from '@/lib/supabase/admin';
import { enrichOrdersWithVariantDetails } from '@/lib/enrich-order-item-variants';
import { buildOrdersForDayReport } from '@/lib/admin/orders-for-day';
import { resolveOrdersReportWindow } from '@/lib/sofia-day-bounds';

const ORDER_ITEM_SELECT =
  'orderid, quantity, price, productid, productvariantid, selected_size, products(name), product_variants(product_variant_property_values(value, properties(name)))';

const ORDER_ITEM_SELECT_FALLBACK =
  'orderid, quantity, price, productid, productvariantid, products(name), product_variants(product_variant_property_values(value, properties(name)))';

type OrderItemRow = Record<string, unknown>;

async function fetchOrderItemsForChunk(orderIds: string[], withSelectedSize: boolean): Promise<OrderItemRow[]> {
  const select = withSelectedSize ? ORDER_ITEM_SELECT : ORDER_ITEM_SELECT_FALLBACK;
  const { data, error } = await (supabaseAdmin as any)
    .from('order_items')
    .select(select)
    .in('orderid', orderIds);
  if (error) throw error;
  return (data ?? []) as unknown as OrderItemRow[];
}

export async function GET(request: NextRequest) {
  return withAdminAuth(request, async () => {
    try {
      const sp = request.nextUrl.searchParams;
      let window;
      try {
        window = resolveOrdersReportWindow({
          range: sp.get('range'),
          start: sp.get('start'),
          end: sp.get('end'),
          day: sp.get('day'),
        });
      } catch (err) {
        const code = err instanceof Error ? err.message : 'INVALID_RANGE';
        const message =
          code === 'INVALID_RANGE_ORDER'
            ? 'Началната дата не може да е след крайната.'
            : 'Очаква се формат YYYY-MM-DD за начало и край, или range=last24h.';
        return structuredAdminErrorResponse({
          code: 'VALIDATION_FAILED',
          title: 'Невалиден период',
          message,
          retryable: false,
          status: 400,
        });
      }

      const { from, to } = window;
      let ordersQuery = supabaseAdmin
        .from('orders')
        .select('orderid, createdat, total, status')
        .gte('createdat', from)
        .order('createdat', { ascending: true });

      ordersQuery = window.inclusiveEnd ? ordersQuery.lte('createdat', to) : ordersQuery.lt('createdat', to);

      const { data: orders, error: ordersError } = await ordersQuery;

      if (ordersError) {
        return structuredAdminErrorResponse({
          code: 'DB_ERROR',
          title: 'Поръчките не се заредиха',
          message: ordersError.message,
          retryable: true,
          status: 500,
        });
      }

      const orderList = orders ?? [];
      const orderIds = orderList.map((o) => String(o.orderid));
      const items: OrderItemRow[] = [];

      if (orderIds.length) {
        const chunks: string[][] = [];
        for (let i = 0; i < orderIds.length; i += 150) chunks.push(orderIds.slice(i, i + 150));

        let withoutSelectedSize = false;
        for (const chunk of chunks) {
          try {
            const rows = await fetchOrderItemsForChunk(chunk, !withoutSelectedSize);
            if (rows.length) items.push(...rows);
          } catch (err: unknown) {
            const pgErr = err as { message?: string; code?: string };
            if (
              !withoutSelectedSize &&
              /selected_size/i.test(String(pgErr.message ?? '')) &&
              pgErr.code === '42703'
            ) {
              withoutSelectedSize = true;
              const rows = await fetchOrderItemsForChunk(chunk, false);
              if (rows.length) items.push(...rows);
              continue;
            }
            return structuredAdminErrorResponse({
              code: 'DB_ERROR',
              title: 'Редовете не се заредиха',
              message: pgErr.message ?? 'Database error',
              retryable: true,
              status: 500,
            });
          }
        }

        await enrichOrdersWithVariantDetails(supabaseAdmin, [{ order_items: items }]);
      }

      const report = buildOrdersForDayReport({
        dayLabel: window.labelBg,
        dayKey: window.rangeKey,
        window,
        orders: orderList,
        items: items as Parameters<typeof buildOrdersForDayReport>[0]['items'],
      });

      return NextResponse.json({
        success: true,
        window: {
          from,
          to,
          inclusiveEnd: window.inclusiveEnd,
          mode: window.mode,
          timeZone: window.timeZone,
        },
        report,
      });
    } catch (err) {
      return structuredAdminErrorResponse({
        code: 'INTERNAL_ERROR',
        title: 'Грешка',
        message: err instanceof Error ? err.message : 'Неуспешно зареждане',
        retryable: true,
        status: 500,
      });
    }
  });
}