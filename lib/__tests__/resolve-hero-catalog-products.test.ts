import { describe, expect, it } from 'vitest';
import { resolveHeroCatalogProducts } from '@/lib/resolve-hero-catalog-products';
import type { Product } from '@/lib/data';

function product(id: string, categories: string[], visible = true): Product {
  return {
    id,
    productid: id,
    category: 'clothes',
    brand: 'B',
    model: 'M',
    color: 'c',
    quantity: 1,
    price: 1,
    visible,
    images: [],
    productTypeID: categories[0],
    producttypeids: categories,
  };
}

describe('resolveHeroCatalogProducts', () => {
  it('merges manual picks and category matches without duplicates', () => {
    const catalog = [product('a', ['cat1']), product('b', ['cat2', 'shirts']), product('c', ['other'])];
    const result = resolveHeroCatalogProducts(catalog, ['a'], ['shirts']);
    expect(result.map((p) => p.productid)).toEqual(['a', 'b']);
  });
});