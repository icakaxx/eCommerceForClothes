import type { SupabaseClient } from '@supabase/supabase-js';
import { enrichOrdersWithVariantDetails } from '@/lib/enrich-order-item-variants';
import { orderItemProductName, variantDisplayFromOrderItem } from '@/lib/order-item-display';
import { sortSizeValues } from '@/lib/variant-stock';

const ORDER_ITEM_SIZE_SELECT =
  'orderid, productid, productvariantid, selected_size, product_variants(product_variant_property_values(value, properties(name)))';

const ORDER_ITEM_SIZE_SELECT_FALLBACK =
  'orderid, productid, productvariantid, product_variants(product_variant_property_values(value, properties(name)))';

type OrderItemSizeRow = {
  orderid: string;
  productid?: string | null;
  productvariantid?: string | null;
  selected_size?: string | null;
  product_variants?: unknown;
};

export function orderItemSizeLabel(row: {
  selected_size?: string | null;
  product_variants?: unknown;
}): string {
  const display = variantDisplayFromOrderItem(row);
  return (display.size ?? String(row.selected_size ?? '')).trim();
}

function isMissingSelectedSizeColumn(error: { message?: string; code?: string } | null): boolean {
  return Boolean(
    error && /selected_size/i.test(String(error.message ?? '')) && (error as { code?: string }).code === '42703'
  );
}

async function loadOrderItemsForSizeAnalysis(
  supabase: SupabaseClient,
  orderIds: string[]
): Promise<OrderItemSizeRow[]> {
  if (!orderIds.length) return [];

  const chunks: string[][] = [];
  for (let i = 0; i < orderIds.length; i += 200) chunks.push(orderIds.slice(i, i + 200));

  const out: OrderItemSizeRow[] = [];
  let useFallback = false;

  for (const chunk of chunks) {
    const select = useFallback ? ORDER_ITEM_SIZE_SELECT_FALLBACK : ORDER_ITEM_SIZE_SELECT;
    const { data, error } = await supabase.from('order_items').select(select).in('orderid', chunk);
    if (error && !useFallback && isMissingSelectedSizeColumn(error)) {
      useFallback = true;
      const retry = await supabase.from('order_items').select(ORDER_ITEM_SIZE_SELECT_FALLBACK).in('orderid', chunk);
      if (retry.data?.length) {
        out.push(
          ...(retry.data as unknown as OrderItemSizeRow[]).map((row) => ({
            ...row,
            orderid: String(row.orderid),
          }))
        );
      }
      continue;
    }
    if (data?.length) {
      out.push(
        ...(data as unknown as OrderItemSizeRow[]).map((row) => ({
          ...row,
          orderid: String(row.orderid),
        }))
      );
    }
  }

  if (out.length) {
    await enrichOrdersWithVariantDetails(supabase, [{ order_items: out } as Record<string, unknown>]);
  }

  return out;
}

async function recentOrderIdsForShipmentWindow(
  supabase: SupabaseClient,
  options?: { recentOrderLimit?: number; windowStart?: string }
): Promise<string[]> {
  const limit = options?.recentOrderLimit ?? 800;
  let ordersQuery = supabase.from('orders').select('orderid').order('createdat', { ascending: false });
  if (options?.windowStart) ordersQuery = ordersQuery.gte('createdat', options.windowStart);
  else ordersQuery = ordersQuery.limit(limit);
  const { data: orders } = await ordersQuery;
  return (orders ?? []).map((o) => String(o.orderid));
}

export function productTypeNameFromOrderItem(row: { products?: unknown }): string {
  const products = row.products;
  const product = Array.isArray(products) ? products[0] : products;
  if (!product || typeof product !== 'object') return '';
  const types = (product as { product_types?: unknown }).product_types;
  const typeRow = Array.isArray(types) ? types[0] : types;
  if (!typeRow || typeof typeRow !== 'object') return '';
  return String((typeRow as { name?: string }).name ?? '').trim();
}

/** Distinct product type names (Якета, Панталони, …) from recent orders — best for daily batch picking. */
export async function fetchShipmentQueueProductTypes(
  supabase: SupabaseClient,
  options?: { recentOrderLimit?: number; windowStart?: string }
): Promise<string[]> {
  const orderIds = await recentOrderIdsForShipmentWindow(supabase, options);
  if (!orderIds.length) return [];

  const { data: items } = await supabase
    .from('order_items')
    .select('products(product_types!products_producttypeid_fkey(name))')
    .in('orderid', orderIds);

  const names = new Set<string>();
  for (const row of items ?? []) {
    const name = productTypeNameFromOrderItem(row as { products?: unknown });
    if (name) names.add(name);
  }

  return [...names].sort((a, b) => a.localeCompare(b, 'bg'));
}

/** Order IDs with at least one line whose product belongs to the given product type name. */
export async function orderIdsForProductTypeName(
  supabase: SupabaseClient,
  typeName: string
): Promise<string[]> {
  const name = typeName.trim();
  if (!name) return [];

  const { data: types } = await supabase.from('product_types').select('producttypeid').eq('name', name);
  const typeIds = (types ?? []).map((t) => t.producttypeid).filter(Boolean);
  if (!typeIds.length) return [];

  const { data: products } = await supabase.from('products').select('productid').in('producttypeid', typeIds);
  const productIds = (products ?? []).map((p) => p.productid).filter(Boolean);
  if (!productIds.length) return [];

  const { data: lines } = await supabase.from('order_items').select('orderid').in('productid', productIds);
  return [...new Set((lines ?? []).map((row) => String(row.orderid)))];
}

/** Distinct catalog product names from recent order lines (for admin shipment queue dropdown). */
export async function fetchShipmentQueueProductNames(
  supabase: SupabaseClient,
  options?: { recentOrderLimit?: number; windowStart?: string }
): Promise<string[]> {
  const orderIds = await recentOrderIdsForShipmentWindow(supabase, options);
  if (!orderIds.length) return [];

  const { data: items } = await supabase
    .from('order_items')
    .select('products(name)')
    .in('orderid', orderIds);

  const names = new Set<string>();
  for (const row of items ?? []) {
    const name = orderItemProductName(row as { products?: { name?: string | null } }).trim();
    if (name && name !== 'Артикул') names.add(name);
  }

  return [...names].sort((a, b) => a.localeCompare(b, 'bg'));
}

/** Order IDs that include at least one line with the given product name (exact match). */
export async function orderIdsForProductName(
  supabase: SupabaseClient,
  productName: string
): Promise<string[]> {
  const name = productName.trim();
  if (!name) return [];

  const { data: products } = await supabase.from('products').select('productid').eq('name', name);
  const productIds = (products ?? []).map((p) => p.productid).filter(Boolean);
  if (!productIds.length) return [];

  const { data: lines } = await supabase.from('order_items').select('orderid').in('productid', productIds);
  return [...new Set((lines ?? []).map((row) => String(row.orderid)))];
}

/** Distinct size labels from recent order lines (snapshot + variant properties). */
export async function fetchShipmentQueueSizes(
  supabase: SupabaseClient,
  options?: { recentOrderLimit?: number; windowStart?: string }
): Promise<string[]> {
  const orderIds = await recentOrderIdsForShipmentWindow(supabase, options);
  if (!orderIds.length) return [];

  const items = await loadOrderItemsForSizeAnalysis(supabase, orderIds);
  const sizes = new Set<string>();
  for (const row of items) {
    const label = orderItemSizeLabel(row);
    if (label) sizes.add(label);
  }

  return sortSizeValues([...sizes]);
}

/** Order IDs with at least one line in the given size (case-insensitive). */
export async function orderIdsForSizeValue(
  supabase: SupabaseClient,
  sizeValue: string,
  options?: { recentOrderLimit?: number; windowStart?: string }
): Promise<string[]> {
  const want = sizeValue.trim().toLowerCase();
  if (!want) return [];

  const orderIds = await recentOrderIdsForShipmentWindow(supabase, options);
  if (!orderIds.length) return [];

  const items = await loadOrderItemsForSizeAnalysis(supabase, orderIds);
  const matches = new Set<string>();
  for (const row of items) {
    const label = orderItemSizeLabel(row);
    if (label.toLowerCase() === want) matches.add(String(row.orderid));
  }

  return [...matches];
}