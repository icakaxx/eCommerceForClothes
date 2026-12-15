/** Legacy SUPER PROMO product category — hidden from storefront and admin category pickers. */
export function isSuperPromoProductTypeName(name: string | null | undefined): boolean {
  if (!name) return false;
  const normalized = name.trim().toLowerCase().replace(/[\s_-]+/g, ' ');
  return normalized === 'super promo' || normalized === 'superpromo';
}

export function filterOutSuperPromoProductTypes<
  T extends { producttypeid: string; name?: string | null; parent_producttypeid?: string | null },
>(types: T[]): T[] {
  const excludedIds = new Set(
    types.filter((t) => isSuperPromoProductTypeName(t.name)).map((t) => t.producttypeid)
  );
  if (excludedIds.size === 0) return types;

  return types
    .filter((t) => !excludedIds.has(t.producttypeid))
    .map((t) =>
      t.parent_producttypeid && excludedIds.has(t.parent_producttypeid)
        ? { ...t, parent_producttypeid: null }
        : t
    );
}