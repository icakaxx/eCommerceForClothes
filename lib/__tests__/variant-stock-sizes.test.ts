import { describe, expect, it } from 'vitest';
import { sortSizeValues } from '@/lib/variant-stock';

describe('sortSizeValues', () => {
  it('orders standard letter sizes XS through XXL', () => {
    expect(sortSizeValues(['XXL', 'M', 'XS', 'L', 'XL', 'S'])).toEqual(['XS', 'S', 'M', 'L', 'XL', 'XXL']);
  });

  it('treats 2XL like XXL for ordering and display', () => {
    expect(sortSizeValues(['L', '2XL', 'M'])).toEqual(['M', 'L', 'XXL']);
  });
});