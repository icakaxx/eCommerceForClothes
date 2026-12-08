import { describe, expect, it } from 'vitest';
import { orderItemSizeLabel } from '@/lib/econt/shipment-product-filter';

describe('orderItemSizeLabel', () => {
  it('prefers selected_size snapshot', () => {
    expect(orderItemSizeLabel({ selected_size: ' L ' })).toBe('L');
  });

  it('reads size from variant property', () => {
    expect(
      orderItemSizeLabel({
        product_variants: {
          product_variant_property_values: [{ value: 'M', properties: { name: 'Размер' } }],
        },
      })
    ).toBe('M');
  });
});