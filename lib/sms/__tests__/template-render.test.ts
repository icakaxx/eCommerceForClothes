import { describe, expect, it } from 'vitest';
import { buildPaymentBlock, renderTemplate } from '@/lib/sms/template-render';
import { estimateSmsSegments } from '@/lib/sms/segments';

describe('template render', () => {
  it('renders allowed placeholders only', () => {
    const out = renderTemplate('Hello {{products}} {{evil}}', { products: 'A', evil: 'x' });
    expect(out).toBe('Hello A ');
  });

  it('builds payment block when shipping unknown', () => {
    const p = buildPaymentBlock({
      codAmount: 59,
      shippingAmount: null,
      totalDue: null,
      shippingKnown: false,
      receiverPaysShipping: true,
    });
    expect(p.totalDueLine).toContain('+ доставка');
  });
});

describe('segments', () => {
  it('counts short gsm as one segment', () => {
    expect(estimateSmsSegments('MODABOX test')).toBe(1);
  });
});