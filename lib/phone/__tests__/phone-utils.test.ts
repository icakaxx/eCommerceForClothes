import { describe, expect, it } from 'vitest';
import {
  caretIndexAfterDigits,
  countDigits,
  detectCountry,
  extractNationalNumber,
  formatNationalAsYouType,
  isValidPhone,
  normalizeDialPrefix,
  toE164,
} from '@/lib/phone/phone-utils';
import { PHONE_COUNTRIES, DEFAULT_COUNTRY } from '@/lib/phone/countries';

describe('E.164 normalization', () => {
  it('normalizes equivalent Bulgarian inputs to the same E.164', () => {
    const expected = '+359879191128';
    expect(toE164('0879191128', 'BG')).toBe(expected);
    expect(toE164('00359879191128', 'BG')).toBe(expected);
    expect(toE164('+359879191128', 'BG')).toBe(expected);
    expect(toE164('+359 87 919 1128', 'BG')).toBe(expected);
  });

  it('converts a leading 00 prefix to +', () => {
    expect(normalizeDialPrefix('00359879191128')).toBe('+359879191128');
    expect(normalizeDialPrefix('0879191128')).toBe('0879191128');
  });

  it('returns null for invalid numbers', () => {
    expect(toE164('123', 'BG')).toBeNull();
    expect(toE164('+359123', 'BG')).toBeNull();
    expect(toE164('', 'BG')).toBeNull();
  });
});

describe('validation', () => {
  it('accepts a valid Bulgarian mobile', () => {
    expect(isValidPhone('0879191128', 'BG')).toBe(true);
  });

  it('rejects an incomplete number', () => {
    expect(isValidPhone('087919', 'BG')).toBe(false);
  });

  it('validates a foreign number by its own plan', () => {
    // German mobile
    expect(isValidPhone('+4915112345678', 'BG')).toBe(true);
  });
});

describe('country detection', () => {
  it('keeps a bare national number as the default country', () => {
    expect(detectCountry('0888123456', 'BG')).toBe('BG');
    expect(detectCountry('879191128', 'BG')).toBe('BG');
  });

  it('detects the country from a 00 dialing prefix', () => {
    expect(detectCountry('0090', 'BG')).toBe('TR');
    expect(detectCountry('0031', 'BG')).toBe('NL');
    expect(detectCountry('0030', 'BG')).toBe('GR');
    expect(detectCountry('0049', 'BG')).toBe('DE');
    expect(detectCountry('0044', 'BG')).toBe('GB');
    expect(detectCountry('0040', 'BG')).toBe('RO');
    expect(detectCountry('0033', 'BG')).toBe('FR');
    expect(detectCountry('0039', 'BG')).toBe('IT');
  });

  it('detects the country from a + dialing prefix', () => {
    expect(detectCountry('+49', 'BG')).toBe('DE');
    expect(detectCountry('+359879191128', 'BG')).toBe('BG');
  });

  it('does not guess a shared calling code (+7 RU/KZ) too early', () => {
    // Only "+7" — ambiguous between Russia and Kazakhstan: keep current.
    expect(detectCountry('+7', 'BG', 'BG')).toBe('BG');
    expect(detectCountry('+7', 'BG', 'RU')).toBe('RU');
  });

  it('disambiguates a shared calling code once enough digits exist', () => {
    expect(detectCountry('+77011234567', 'BG')).toBe('KZ');
    expect(detectCountry('+79161234567', 'BG')).toBe('RU');
  });
});

describe('pasted international numbers', () => {
  it('extracts the national number and country', () => {
    const res = extractNationalNumber('+359879191128', 'BG');
    expect(res?.country).toBe('BG');
    expect(res?.national).toBe('879191128');
  });

  it('handles a pasted 00-prefixed number', () => {
    const res = extractNationalNumber('0049015112345678', 'BG');
    expect(res?.country).toBe('DE');
  });
});

describe('as-you-type formatting', () => {
  it('formats a partial Bulgarian number without throwing', () => {
    const partial = formatNationalAsYouType('8879', 'BG');
    expect(partial.replace(/\D/g, '')).toBe('8879');
  });
});

describe('caret helpers', () => {
  it('counts digits', () => {
    expect(countDigits('+359 87 919')).toBe(8);
  });

  it('finds caret index after N digits', () => {
    expect(caretIndexAfterDigits('87 919 128', 2)).toBe(2);
    expect(caretIndexAfterDigits('87 919 128', 3)).toBe(4);
  });
});

describe('country metadata', () => {
  it('puts Bulgaria first and includes European countries', () => {
    expect(PHONE_COUNTRIES[0].iso).toBe(DEFAULT_COUNTRY);
    expect(PHONE_COUNTRIES.length).toBeGreaterThan(40);
    const bg = PHONE_COUNTRIES.find((c) => c.iso === 'BG');
    expect(bg?.callingCode).toBe('359');
    expect(bg?.nameBg).toBe('България');
  });

  it('derives dialing codes from library metadata', () => {
    const de = PHONE_COUNTRIES.find((c) => c.iso === 'DE');
    expect(de?.callingCode).toBe('49');
  });
});