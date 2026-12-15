import { describe, expect, it } from 'vitest';
import {
  filterOutSuperPromoProductTypes,
  isSuperPromoProductTypeName,
} from '@/lib/excluded-product-types';

describe('isSuperPromoProductTypeName', () => {
  it('matches common SUPER PROMO labels', () => {
    expect(isSuperPromoProductTypeName('SUPER PROMO')).toBe(true);
    expect(isSuperPromoProductTypeName('super-promo')).toBe(true);
    expect(isSuperPromoProductTypeName('Super  Promo')).toBe(true);
    expect(isSuperPromoProductTypeName('Jackets')).toBe(false);
  });
});

describe('filterOutSuperPromoProductTypes', () => {
  it('removes super promo and detaches children', () => {
    const result = filterOutSuperPromoProductTypes([
      { producttypeid: '1', name: 'SUPER PROMO', parent_producttypeid: null },
      { producttypeid: '2', name: 'Sub', parent_producttypeid: '1' },
      { producttypeid: '3', name: 'Other', parent_producttypeid: null },
    ]);
    expect(result.map((r) => r.producttypeid)).toEqual(['2', '3']);
    expect(result.find((r) => r.producttypeid === '2')?.parent_producttypeid).toBeNull();
  });
});