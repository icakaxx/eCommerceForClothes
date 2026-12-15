import type { Product } from '@/lib/data';
import { isListedOnStorefront } from '@/lib/product-availability';
import { productListedInCategory } from '@/lib/product-category-filter';

/** Manual hero picks first, then products from linked categories (deduped). */
export function resolveHeroCatalogProducts(
  allProducts: Product[],
  manualProductIds: string[],
  categoryIds: string[]
): Product[] {
  const byId = new Map<string, Product>();
  for (const product of allProducts) {
    const id = String(product.id || product.productid || '');
    if (id) byId.set(id, product);
  }

  const ordered: Product[] = [];
  const seen = new Set<string>();

  const add = (product: Product | undefined) => {
    if (!product || !isListedOnStorefront(product)) return;
    const id = String(product.id || product.productid || '');
    if (!id || seen.has(id)) return;
    seen.add(id);
    ordered.push(product);
  };

  for (const id of manualProductIds) {
    add(byId.get(id));
  }

  if (categoryIds.length > 0) {
    for (const product of allProducts) {
      if (categoryIds.some((categoryId) => productListedInCategory(product, categoryId))) {
        add(product);
      }
    }
  }

  return ordered;
}