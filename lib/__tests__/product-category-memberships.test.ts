import { describe, expect, it } from 'vitest';
import { normalizeProductTypeIds } from '@/lib/product-category-memberships';

describe('normalizeProductTypeIds', () => {
  it('keeps the primary category first and removes duplicates', () => {
    expect(normalizeProductTypeIds('primary', ['extra', 'primary', 'extra'])).toEqual([
      'primary',
      'extra',
    ]);
  });

  it('ignores invalid additional values', () => {
    expect(normalizeProductTypeIds('primary', null)).toEqual(['primary']);
  });
});
