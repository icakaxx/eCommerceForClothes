import type { SupabaseClient } from '@supabase/supabase-js';

const VARIANT_PV_SELECT = `productvariantid,
  product_variant_property_values(
    value,
    properties(name)
  )`;

type OrderItemLike = Record<string, unknown> & {
  productvariantid?: string | null;
  product_variants?: unknown;
};

function variantPropertyRows(variantJoin: unknown): unknown[] {
  const variant = Array.isArray(variantJoin) ? variantJoin[0] : variantJoin;
  if (!variant || typeof variant !== 'object') return [];
  const rows = (variant as { product_variant_property_values?: unknown[] }).product_variant_property_values;
  return Array.isArray(rows) ? rows : [];
}

function itemNeedsVariantEnrich(item: OrderItemLike): string | null {
  const vid = item.productvariantid ? String(item.productvariantid).trim() : '';
  if (!vid) return null;
  const rows = variantPropertyRows(item.product_variants);
  if (rows.length === 0) return vid;
  const hasNamedValue = rows.some((row) => {
    if (!row || typeof row !== 'object') return false;
    const value = String((row as { value?: string }).value ?? '').trim();
    if (!value) return false;
    const props = (row as { properties?: { name?: string } | { name?: string }[] }).properties;
    const name = Array.isArray(props) ? props[0]?.name : props?.name;
    return Boolean(String(name ?? '').trim());
  });
  return hasNamedValue ? null : vid;
}

async function loadVariantsById(
  supabase: SupabaseClient,
  variantIds: string[]
): Promise<Map<string, Record<string, unknown>>> {
  if (!variantIds.length) return new Map();
  const { data, error } = await supabase
    .from('product_variants')
    .select(VARIANT_PV_SELECT)
    .in('productvariantid', variantIds);
  if (error || !data?.length) return new Map();
  return new Map(data.map((row) => [String(row.productvariantid), row as Record<string, unknown>]));
}

function attachVariants(items: OrderItemLike[], byId: Map<string, Record<string, unknown>>) {
  for (const item of items) {
    const vid = item.productvariantid ? String(item.productvariantid) : '';
    const variant = vid ? byId.get(vid) : undefined;
    if (variant) item.product_variants = variant;
  }
}

/** Ensures each order line has variant property values (size, color, …) for admin display. */
export async function enrichOrdersWithVariantDetails(
  supabase: SupabaseClient,
  orders: Array<Record<string, unknown>>
): Promise<void> {
  const variantIds = new Set<string>();
  for (const order of orders) {
    for (const item of (order.order_items as OrderItemLike[] | undefined) ?? []) {
      const vid = itemNeedsVariantEnrich(item);
      if (vid) variantIds.add(vid);
    }
  }
  if (!variantIds.size) return;

  const byId = await loadVariantsById(supabase, [...variantIds]);
  for (const order of orders) {
    attachVariants((order.order_items as OrderItemLike[] | undefined) ?? [], byId);
  }
}

export async function enrichOrderItemRowsWithVariantDetails(
  supabase: SupabaseClient,
  items: OrderItemLike[]
): Promise<void> {
  const variantIds = new Set<string>();
  for (const item of items) {
    const vid = itemNeedsVariantEnrich(item);
    if (vid) variantIds.add(vid);
  }
  if (!variantIds.size) return;
  const byId = await loadVariantsById(supabase, [...variantIds]);
  attachVariants(items, byId);
}