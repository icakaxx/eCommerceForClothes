import { describe, expect, it } from 'vitest';
import {
  isInconsistentAmountSms,
  isLikelyZeroAmountSms,
  resolveShipmentPaymentAmounts,
} from '@/lib/sms/payment-amounts';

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

describe('receiverDue less than COD (courier fee only)', () => {
  it('uses receiver due as shipping and sums total', () => {
    const r = resolveShipmentPaymentAmounts({
      shipment: {
        expected_cod_amount: 59.64,
        receiver_due_amount: 5.07,
        merchant_delivery_cost: 4.5,
      },
      order: { total: 64.14, deliverycost: 4.5 },
    });
    expect(r.codAmount).toBe(59.64);
    expect(r.shippingAmount).toBe(5.07);
    expect(r.totalDue).toBe(64.71);
  });
});

describe('isInconsistentAmountSms', () => {
  it('flags total below COD', () => {
    const bad = `Дължима сума: 59,64 € + 4,50 € доставка.\n\nОбщо: 5,07 €.`;
    expect(isInconsistentAmountSms(bad)).toBe(true);
  });
});