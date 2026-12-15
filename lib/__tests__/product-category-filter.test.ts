import { describe, expect, it } from 'vitest';
import {
  getProductCategoryIds,
  productListedInCategory,
  productMatchesCategoryFilter,
} from '@/lib/product-category-filter';
import type { Product } from '@/lib/data';

const sample = {
  id: '1',
  category: 'clothes' as const,
  brand: 'B',
  model: 'M',
  color: 'x',
  quantity: 1,
  price: 1,
  visible: true,
  images: [],
  productTypeID: 'primary',
  additionalProductTypeIds: ['extra'],
};

describe('getProductCategoryIds', () => {
  it('merges primary and additional categories', () => {
    expect(getProductCategoryIds(sample)).toEqual(['primary', 'extra']);
  });

  it('prefers producttypeids when present', () => {
    const p = { ...sample, producttypeids: ['a', 'b'] };
    expect(getProductCategoryIds(p)).toEqual(['a', 'b']);
  });
});

describe('productMatchesCategoryFilter', () => {
  const tree = [
    {
      producttypeid: 'parent',
      children: [{ producttypeid: 'child' }],
    },
    { producttypeid: 'extra' },
  ];

  it('matches additional leaf category', () => {
    expect(productMatchesCategoryFilter(sample as Product, 'extra', tree)).toBe(true);
    expect(productMatchesCategoryFilter(sample as Product, 'other', tree)).toBe(false);
  });

  it('matches child when product is in additional child category', () => {
    const p = { ...sample, productTypeID: 'primary', additionalProductTypeIds: ['child'] };
    expect(productMatchesCategoryFilter(p as Product, 'parent', tree)).toBe(true);
    expect(productListedInCategory(p as Product, 'child')).toBe(true);
  });
});