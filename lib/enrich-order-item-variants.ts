import type { SupabaseClient } from '@supabase/supabase-js';
import { isSizePropertyKey } from '@/lib/variant-stock';

const VARIANT_PV_SELECT = `productvariantid,
  productid,
  product_variant_property_values(
    value,
    properties(name)
  )`;

type OrderItemLike = Record<string, unknown> & {
  productid?: string | null;
  productvariantid?: string | null;
  selected_size?: string | null;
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

function propertyName(pvv: {
  properties?: { name?: string | null } | Array<{ name?: string | null }> | null;
}): string {
  const props = pvv.properties;
  if (Array.isArray(props)) return (props[0]?.name ?? '').trim();
  return (props?.name ?? '').trim();
}

function matchVariantBySize(
  variants: Array<Record<string, unknown>>,
  size: string
): Record<string, unknown> | undefined {
  const want = size.trim().toLowerCase();
  for (const variant of variants) {
    const rows = (variant.product_variant_property_values as Array<{
      value?: string;
      properties?: { name?: string | null } | Array<{ name?: string | null }> | null;
    }> | undefined) ?? [];
    for (const pvv of rows) {
      const name = propertyName(pvv);
      const value = String(pvv.value ?? '').trim();
      if (!name || !value) continue;
      if (!isSizePropertyKey(name, name)) continue;
      if (value.toLowerCase() === want) return variant;
    }
  }
  return undefined;
}

async function resolveMissingVariantIds(
  supabase: SupabaseClient,
  items: OrderItemLike[]
): Promise<void> {
  const byProduct = new Map<string, { items: OrderItemLike[]; sizes: Set<string> }>();

  for (const item of items) {
    if (item.productvariantid) continue;
    const productId = item.productid ? String(item.productid).trim() : '';
    const size = String(item.selected_size ?? '').trim();
    if (!productId || !size) continue;

    const bucket = byProduct.get(productId) ?? { items: [], sizes: new Set() };
    bucket.items.push(item);
    bucket.sizes.add(size);
    byProduct.set(productId, bucket);
  }

  if (!byProduct.size) return;

  const productIds = [...byProduct.keys()];
  const { data: variants } = await supabase
    .from('product_variants')
    .select(VARIANT_PV_SELECT)
    .in('productid', productIds);

  const variantsByProduct = new Map<string, Array<Record<string, unknown>>>();
  for (const row of variants ?? []) {
    const pid = String(row.productid);
    const list = variantsByProduct.get(pid) ?? [];
    list.push(row as Record<string, unknown>);
    variantsByProduct.set(pid, list);
  }

  for (const [productId, { items: affected, sizes }] of byProduct) {
    const productVariants = variantsByProduct.get(productId) ?? [];
    for (const size of sizes) {
      const matched = matchVariantBySize(productVariants, size);
      if (!matched) continue;
      for (const item of affected) {
        if (String(item.selected_size ?? '').trim().toLowerCase() !== size.toLowerCase()) continue;
        item.productvariantid = matched.productvariantid != null ? String(matched.productvariantid) : null;
        item.product_variants = matched;
      }
    }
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

  const allItems = orders.flatMap((order) => (order.order_items as OrderItemLike[] | undefined) ?? []);
  await resolveMissingVariantIds(supabase, allItems);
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
  await resolveMissingVariantIds(supabase, items);
}