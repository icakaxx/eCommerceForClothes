import { isSizePropertyKey } from '@/lib/variant-stock';

type OrderItemLike = Record<string, unknown> & {
  quantity?: number | null;
  products?: { name?: string } | { name?: string }[] | null;
  product_variants?: {
    product_variant_property_values?: Array<{
      value?: string;
      properties?: { name?: string } | { name?: string }[] | null;
    }>;
  } | null;
  selected_size?: string | null;
};

function productName(item: OrderItemLike): string {
  const p = item.products;
  if (Array.isArray(p)) return String(p[0]?.name ?? 'Артикул');
  return String(p?.name ?? 'Артикул');
}

function propertyName(
  pvv: { properties?: { name?: string } | { name?: string }[] | null }
): string {
  const props = pvv.properties;
  if (Array.isArray(props)) return String(props[0]?.name ?? '').trim();
  return String(props?.name ?? '').trim();
}

export type AdminOrderLineDisplay = {
  name: string;
  quantity: number;
  size: string | null;
  color: string | null;
  extras: string[];
};

export function formatOrderItemForAdmin(item: OrderItemLike): AdminOrderLineDisplay {
  const name = productName(item);
  const quantity = Number(item.quantity ?? 1);
  let size: string | null = item.selected_size ? String(item.selected_size) : null;
  let color: string | null = null;
  const extras: string[] = [];

  const rows = item.product_variants?.product_variant_property_values ?? [];
  for (const pvv of rows) {
    const prop = propertyName(pvv);
    const value = String(pvv.value ?? '').trim();
    if (!prop || !value) continue;
    const lower = prop.toLowerCase();
    if (isSizePropertyKey(prop, lower)) {
      if (!size) size = value;
      continue;
    }
    if (lower.includes('цвят') || lower.includes('color')) {
      color = value;
      continue;
    }
    extras.push(`${prop}: ${value}`);
  }

  return { name, quantity, size, color, extras };
}