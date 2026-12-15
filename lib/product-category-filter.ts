import type { Product } from '@/lib/data';

type CategoryTreeNode = {
  producttypeid: string;
  children?: CategoryTreeNode[];
};

type ProductWithCategories = Product & {
  producttypeid?: string;
  producttypeids?: string[];
  additionalProductTypeIds?: string[];
};

/** All category IDs assigned to a product (primary + additional memberships). */
export function getProductCategoryIds(product: ProductWithCategories): string[] {
  const primary = product.productTypeID ?? product.producttypeid;
  const combined = product.producttypeids;
  if (Array.isArray(combined) && combined.length > 0) {
    return [...new Set(combined.map(String).filter(Boolean))];
  }

  const ids: string[] = [];
  if (primary) ids.push(String(primary));
  if (Array.isArray(product.additionalProductTypeIds)) {
    for (const id of product.additionalProductTypeIds) {
      if (id) ids.push(String(id));
    }
  }
  return [...new Set(ids)];
}

export function productListedInCategory(product: ProductWithCategories, categoryId: string): boolean {
  const target = String(categoryId);
  return getProductCategoryIds(product).some((id) => id === target);
}

/** Matches StorePage / header category filter, including parent categories and child membership. */
export function productMatchesCategoryFilter(
  product: ProductWithCategories,
  activeCategoryFilter: string,
  productTypes: CategoryTreeNode[]
): boolean {
  if (activeCategoryFilter === 'all') return true;

  const categoryIds = getProductCategoryIds(product);
  const productType = productTypes.find((type) => type.producttypeid === activeCategoryFilter);
  if (!productType) {
    return product.category === activeCategoryFilter;
  }

  const children = productType.children ?? [];
  if (children.length > 0) {
    const childCategoryIds = children.map((child) => child.producttypeid);
    if (categoryIds.includes(activeCategoryFilter)) return true;
    return categoryIds.some((id) => childCategoryIds.includes(id));
  }

  return categoryIds.includes(activeCategoryFilter);
}