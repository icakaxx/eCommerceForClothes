import { describe, expect, it } from 'vitest';
import { isLikelyZeroAmountSms, resolveShipmentPaymentAmounts } from '@/lib/sms/payment-amounts';

describe('resolveShipmentPaymentAmounts', () => {
  it('uses expected_cod when tracking collected is null', () => {
    const r = resolveShipmentPaymentAmounts({
      shipment: { collected_cod_amount: null, expected_cod_amount: 59, merchant_delivery_cost: 4.53 },
      order: { total: 63.53, deliverycost: 4.53, subtotal: 59 },
    });
    expect(r.codAmount).toBe(59);
    expect(r.totalDue).toBeGreaterThan(0);
  });

  it('falls back to order total minus delivery', () => {
    const r = resolveShipmentPaymentAmounts({
      shipment: {},
      order: { total: 63.53, deliverycost: 4.53, order_items: [{ price: 29.5, quantity: 2 }] },
    });
    expect(r.codAmount).toBe(59);
    expect(r.receiverPaysShipping).toBe(true);
  });
});

describe('isLikelyZeroAmountSms', () => {
  it('detects zero amount line', () => {
    expect(isLikelyZeroAmountSms('Дължима сума: 0,00 € + доставка.')).toBe(true);
    expect(isLikelyZeroAmountSms('Дължима сума: 59,00 € + доставка.')).toBe(false);
  });
});