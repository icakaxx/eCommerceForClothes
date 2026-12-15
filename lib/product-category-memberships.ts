type DbClient = {
  from: (table: string) => any;
};

export function normalizeProductTypeIds(primaryId: string, additionalIds: unknown): string[] {
  const ids = Array.isArray(additionalIds) ? additionalIds : [];
  return [...new Set([primaryId, ...ids.map(String)].map((id) => id.trim()).filter(Boolean))];
}

/** Syncs all category memberships. The legacy products.producttypeid remains the primary category. */
export async function syncProductCategoryMemberships(
  db: DbClient,
  productId: string,
  primaryId: string,
  additionalIds: unknown
): Promise<{ available: boolean; error?: unknown }> {
  const ids = normalizeProductTypeIds(primaryId, additionalIds);
  const deleted = await db.from('product_product_types').delete().eq('productid', productId);
  if (deleted.error) return { available: true, error: deleted.error };

  const inserted = await db.from('product_product_types').insert(
    ids.map((producttypeid, index) => ({
      productid: productId,
      producttypeid,
      is_primary: index === 0,
    }))
  );
  return inserted.error
    ? { available: true, error: inserted.error }
    : { available: true };
}

export async function loadProductCategoryIds(
  db: DbClient,
  productId: string,
  fallbackPrimaryId: string
): Promise<string[]> {
  const { data, error } = await db
    .from('product_product_types')
    .select('producttypeid')
    .eq('productid', productId);
  if (error || !data?.length) return fallbackPrimaryId ? [fallbackPrimaryId] : [];
  return normalizeProductTypeIds(fallbackPrimaryId, data.map((row: any) => row.producttypeid));
}
