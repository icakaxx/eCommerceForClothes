import {
  AsYouType,
  parsePhoneNumberFromString,
  type CountryCode,
} from 'libphonenumber-js';
import {
  CALLING_CODE_TO_COUNTRIES,
  DEFAULT_COUNTRY,
  getPhoneCountry,
  PHONE_COUNTRIES,
} from '@/lib/phone/countries';

const SUPPORTED_ISO = new Set(PHONE_COUNTRIES.map((c) => c.iso));

/**
 * For calling codes shared by a country and a microstate that uses the same
 * numbering plan, the main country wins (e.g. 39 → Italy, shared with Vatican).
 * Codes with two significant countries (e.g. 7 → Russia/Kazakhstan) are left
 * out so they stay ambiguous until enough digits disambiguate.
 */
const PRIMARY_FOR_SHARED_CODE: Record<string, CountryCode> = {
  '39': 'IT',
};

/**
 * Convert a leading `00` international prefix to `+`. Leaves everything else
 * untouched. `00359...` → `+359...`, `0879...` (national) stays as-is.
 */
export function normalizeDialPrefix(raw: string): string {
  const trimmed = raw.trim();
  if (trimmed.startsWith('00')) {
    return `+${trimmed.slice(2)}`;
  }
  return trimmed;
}

/** True when the input explicitly carries an international prefix (`+` or `00`). */
export function hasInternationalPrefix(raw: string): boolean {
  const trimmed = raw.trim();
  return trimmed.startsWith('+') || trimmed.startsWith('00');
}

/**
 * Normalize any accepted input to E.164, or `null` when not a valid number.
 * A bare national number is interpreted using `defaultCountry` and is never
 * assumed to belong to a foreign country.
 */
export function toE164(
  raw: string,
  defaultCountry: CountryCode = DEFAULT_COUNTRY
): string | null {
  if (!raw || !raw.trim()) return null;
  const normalized = normalizeDialPrefix(raw);
  const parsed = parsePhoneNumberFromString(normalized, defaultCountry);
  if (!parsed || !parsed.isValid()) return null;
  return parsed.number;
}

export function isValidPhone(
  raw: string,
  defaultCountry: CountryCode = DEFAULT_COUNTRY
): boolean {
  return toE164(raw, defaultCountry) !== null;
}

/**
 * Detect the country for the current input.
 *
 * - A bare national number resolves to `defaultCountry`.
 * - An international number resolves via libphonenumber once enough digits are
 *   present; shared calling codes (e.g. +7 RU/KZ) are not guessed early and
 *   fall back to `currentCountry` until the library can disambiguate.
 */
export function detectCountry(
  raw: string,
  defaultCountry: CountryCode = DEFAULT_COUNTRY,
  currentCountry: CountryCode = defaultCountry
): CountryCode {
  if (!raw || !raw.trim()) return currentCountry;

  if (!hasInternationalPrefix(raw)) {
    return defaultCountry;
  }

  const normalized = normalizeDialPrefix(raw);
  const parsed = parsePhoneNumberFromString(normalized, defaultCountry);
  if (parsed?.country && SUPPORTED_ISO.has(parsed.country)) {
    return parsed.country;
  }

  // No full parse yet — try to match a unique calling code prefix.
  const digits = normalized.replace(/[^\d]/g, '');
  for (let len = Math.min(digits.length, 4); len >= 1; len--) {
    const codeCandidate = digits.slice(0, len);
    const matches = CALLING_CODE_TO_COUNTRIES.get(codeCandidate);
    if (matches && matches.length === 1) {
      return matches[0].iso;
    }
    if (matches && matches.length > 1) {
      // Shared calling code.
      if (matches.some((m) => m.iso === currentCountry)) return currentCountry;
      const primary = PRIMARY_FOR_SHARED_CODE[codeCandidate];
      if (primary && matches.some((m) => m.iso === primary)) return primary;
      // Two significant countries: keep current until digits disambiguate.
      return currentCountry;
    }
  }

  return currentCountry;
}

/**
 * Format the national part (without calling code) as the user types, using the
 * selected country's numbering plan.
 */
export function formatNationalAsYouType(
  nationalInput: string,
  country: CountryCode
): string {
  if (!nationalInput) return '';
  const formatter = new AsYouType(country);
  // Feed only the national portion; AsYouType renders grouping for the plan.
  return formatter.input(nationalInput);
}

/**
 * Given an international input (`+`/`00`), return the national significant
 * number so the UI can show it without duplicating the dialing code.
 */
export function extractNationalNumber(
  raw: string,
  defaultCountry: CountryCode = DEFAULT_COUNTRY
): { country: CountryCode; national: string } | null {
  const normalized = normalizeDialPrefix(raw);
  const parsed = parsePhoneNumberFromString(normalized, defaultCountry);
  if (!parsed) return null;
  const country = parsed.country && SUPPORTED_ISO.has(parsed.country)
    ? parsed.country
    : defaultCountry;
  return { country, national: parsed.nationalNumber };
}

/** Count of digits in a string (used for caret preservation). */
export function countDigits(value: string): number {
  return (value.match(/\d/g) ?? []).length;
}

/**
 * Index into `formatted` just after the Nth digit. Used to restore the caret
 * after reformatting so editing/deleting never jumps unexpectedly.
 */
export function caretIndexAfterDigits(formatted: string, digitCount: number): number {
  if (digitCount <= 0) return 0;
  let seen = 0;
  for (let i = 0; i < formatted.length; i++) {
    if (/\d/.test(formatted[i])) {
      seen++;
      if (seen === digitCount) return i + 1;
    }
  }
  return formatted.length;
}

export { getPhoneCountry, DEFAULT_COUNTRY };