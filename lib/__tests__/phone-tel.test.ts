import { describe, expect, it } from 'vitest';
import { phoneTelHref } from '@/lib/phone-tel';

describe('phoneTelHref', () => {
  it('normalizes Bulgarian mobile for tel:', () => {
    expect(phoneTelHref('0888 123 456')).toBe('tel:+359888123456');
  });

  it('keeps international format', () => {
    expect(phoneTelHref('+359 88 812 3456')).toBe('tel:+359888123456');
  });

  it('returns null for empty', () => {
    expect(phoneTelHref('')).toBeNull();
  });
});