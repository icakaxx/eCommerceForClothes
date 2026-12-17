import { describe, expect, it } from 'vitest';
import {
  orderRowSurfaceClass,
  shipmentCallStatusSelectValue,
} from '@/lib/admin/shipment-order-call-status';

describe('shipment call status UI', () => {
  it('maps new orders to pending select value', () => {
    expect(shipmentCallStatusSelectValue('new')).toBe('pending');
  });

  it('keeps label shipment highlight over call status row tint', () => {
    const surface = orderRowSurfaceClass({
      labelCreated: true,
      shipmentHighlight: 'latest',
      orderStatus: 'cancelled',
    });
    expect(surface).toContain('amber');
    expect(surface).not.toContain('red');
  });

  it('applies call status tint when no label', () => {
    const surface = orderRowSurfaceClass({
      labelCreated: false,
      shipmentHighlight: 'none',
      orderStatus: 'cancelled',
    });
    expect(surface).toContain('red');
  });
});