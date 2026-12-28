import 'server-only';

import type { SupabaseClient } from '@supabase/supabase-js';

export async function batchFirstImagesByVariantAndProduct(
  supabase: SupabaseClient,
  variantIds: string[],
  productIds: string[]
): Promise<{ byVariant: Record<string, string>; byProduct: Record<string, string> }> {
  const byVariant: Record<string, string> = {};
  const byProduct: Record<string, string> = {};

  if (variantIds.length) {
    const { data } = await supabase
      .from('product_images')
      .select('productvariantid, imageurl')
      .in('productvariantid', variantIds);
    for (const row of data ?? []) {
      const vid = row.productvariantid ? String(row.productvariantid) : '';
      if (vid && row.imageurl && !byVariant[vid]) byVariant[vid] = String(row.imageurl);
    }
  }

  if (productIds.length) {
    const { data } = await supabase
      .from('product_images')
      .select('productid, imageurl')
      .in('productid', productIds)
      .is('productvariantid', null);
    for (const row of data ?? []) {
      const pid = row.productid ? String(row.productid) : '';
      if (pid && row.imageurl && !byProduct[pid]) byProduct[pid] = String(row.imageurl);
    }
  }

  return { byVariant, byProduct };
}

export function resolveItemImageUrl(
  item: { productvariantid?: string | null; productid?: string | null },
  maps: { byVariant: Record<string, string>; byProduct: Record<string, string> }
): string | null {
  const vid = item.productvariantid ? String(item.productvariantid) : '';
  if (vid && maps.byVariant[vid]) return maps.byVariant[vid];
  const pid = item.productid ? String(item.productid) : '';
  if (pid && maps.byProduct[pid]) return maps.byProduct[pid];
  return null;
}