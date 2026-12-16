export const runtime = 'nodejs';

import { NextRequest, NextResponse } from 'next/server';
import { withAdminAuth, structuredAdminErrorResponse } from '@/lib/admin-api-auth';
import { supabaseAdmin } from '@/lib/supabase/admin';
import { enrichOrdersWithVariantDetails } from '@/lib/enrich-order-item-variants';
import { buildOrdersForDayReport } from '@/lib/admin/orders-for-day';
import { sofiaDayBounds } from '@/lib/sofia-day-bounds';

const ORDER_ITEM_SELECT = `orderid, quantity, price, productid, productvariantid, selected_size,
  products(name),
  product_variants(product_variant_property_values(value, properties(name)))`;

const ORDER_ITEM_SELECT_FALLBACK = `orderid, quantity, price, productid, productvariantid,
  products(name),
  product_variants(product_variant_property_values(value, properties(name)))`;

export async function GET(request: NextRequest) {
  return withAdminAuth(request, async () => {
    try {
      const sp = request.nextUrl.searchParams;
      const dayParam = sp.get('day');
      const reference = dayParam ? new Date(`${dayParam}T12:00:00`) : new Date();
      if (dayParam && Number.isNaN(reference.getTime())) {
        return structuredAdminErrorResponse({
          code: 'VALIDATION_FAILED',
          title: 'Невалидна дата',
          message: 'Очаква се формат YYYY-MM-DD.',
          retryable: false,
          status: 400,
        });
      }

      const { from, to, dayKey, labelBg } = sofiaDayBounds(reference);

      const { data: orders, error: ordersError } = await supabaseAdmin
        .from('orders')
        .select('orderid, createdat, total, status')
        .gte('createdat', from)
        .lt('createdat', to)
        .order('createdat', { ascending: true });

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
      let items: Record<string, unknown>[] = [];

      if (orderIds.length) {
        const chunks: string[][] = [];
        for (let i = 0; i < orderIds.length; i += 150) chunks.push(orderIds.slice(i, i + 150));

        let useFallback = false;
        for (const chunk of chunks) {
          const select = useFallback ? ORDER_ITEM_SELECT_FALLBACK : ORDER_ITEM_SELECT;
          const { data, error } = await supabaseAdmin.from('order_items').select(select).in('orderid', chunk);
          if (error && !useFallback && /selected_size/i.test(String(error.message)) && error.code === '42703') {
            useFallback = true;
            const retry = await supabaseAdmin.from('order_items').select(ORDER_ITEM_SELECT_FALLBACK).in('orderid', chunk);
            if (retry.data?.length) items.push(...retry.data);
            continue;
          }
          if (error) {
            return structuredAdminErrorResponse({
              code: 'DB_ERROR',
              title: 'Редовете не се заредиха',
              message: error.message,
              retryable: true,
              status: 500,
            });
          }
          if (data?.length) items.push(...data);
        }

        await enrichOrdersWithVariantDetails(supabaseAdmin, [{ order_items: items } as Record<string, unknown>]);
      }

      const report = buildOrdersForDayReport({
        dayLabel: labelBg,
        dayKey,
        orders: orderList,
        items: items as Parameters<typeof buildOrdersForDayReport>[0]['items'],
      });

      return NextResponse.json({
        success: true,
        window: { from, to, timeZone: 'Europe/Sofia' },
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