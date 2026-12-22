import type { CountryCode } from 'libphonenumber-js';
import { getCountryCallingCode } from 'libphonenumber-js';

/**
 * European countries supported by the checkout phone input.
 * Dialing codes are NOT hard-coded here — they come from libphonenumber-js
 * metadata via {@link getCountryCallingCode}. Only the Bulgarian display name
 * is maintained locally (the library does not ship localized names).
 */
export const EUROPEAN_COUNTRY_NAMES_BG: Record<string, string> = {
  AL: 'Албания',
  AD: 'Андора',
  AM: 'Армения',
  AT: 'Австрия',
  AZ: 'Азербайджан',
  BY: 'Беларус',
  BE: 'Белгия',
  BA: 'Босна и Херцеговина',
  BG: 'България',
  HR: 'Хърватия',
  CY: 'Кипър',
  CZ: 'Чехия',
  DK: 'Дания',
  EE: 'Естония',
  FI: 'Финландия',
  FR: 'Франция',
  GE: 'Грузия',
  DE: 'Германия',
  GR: 'Гърция',
  HU: 'Унгария',
  IS: 'Исландия',
  IE: 'Ирландия',
  IT: 'Италия',
  KZ: 'Казахстан',
  XK: 'Косово',
  LV: 'Латвия',
  LI: 'Лихтенщайн',
  LT: 'Литва',
  LU: 'Люксембург',
  MT: 'Малта',
  MD: 'Молдова',
  MC: 'Монако',
  ME: 'Черна гора',
  NL: 'Нидерландия',
  MK: 'Северна Македония',
  NO: 'Норвегия',
  PL: 'Полша',
  PT: 'Португалия',
  RO: 'Румъния',
  RU: 'Русия',
  SM: 'Сан Марино',
  RS: 'Сърбия',
  SK: 'Словакия',
  SI: 'Словения',
  ES: 'Испания',
  SE: 'Швеция',
  CH: 'Швейцария',
  TR: 'Турция',
  UA: 'Украйна',
  GB: 'Обединено кралство',
  VA: 'Ватикана',
};

export const DEFAULT_COUNTRY: CountryCode = 'BG';

export type PhoneCountry = {
  iso: CountryCode;
  nameBg: string;
  callingCode: string;
  flag: string;
};

/** ISO 3166-1 alpha-2 → flag emoji via regional indicator symbols. */
export function flagEmoji(iso: string): string {
  const code = iso.toUpperCase();
  if (!/^[A-Z]{2}$/.test(code)) return '🏳️';
  const base = 0x1f1e6;
  return String.fromCodePoint(
    base + (code.charCodeAt(0) - 65),
    base + (code.charCodeAt(1) - 65)
  );
}

function safeCallingCode(iso: CountryCode): string | null {
  try {
    return getCountryCallingCode(iso);
  } catch {
    return null;
  }
}

/**
 * Supported countries, Bulgaria first then alphabetically by Bulgarian name.
 * Countries without libphonenumber metadata are skipped defensively.
 */
export const PHONE_COUNTRIES: PhoneCountry[] = (() => {
  const entries = Object.entries(EUROPEAN_COUNTRY_NAMES_BG)
    .map(([iso, nameBg]) => {
      const callingCode = safeCallingCode(iso as CountryCode);
      if (!callingCode) return null;
      return {
        iso: iso as CountryCode,
        nameBg,
        callingCode,
        flag: flagEmoji(iso),
      } satisfies PhoneCountry;
    })
    .filter((x): x is PhoneCountry => x !== null);

  entries.sort((a, b) => {
    if (a.iso === DEFAULT_COUNTRY) return -1;
    if (b.iso === DEFAULT_COUNTRY) return 1;
    return a.nameBg.localeCompare(b.nameBg, 'bg');
  });

  return entries;
})();

const COUNTRY_BY_ISO = new Map<string, PhoneCountry>(
  PHONE_COUNTRIES.map((c) => [c.iso, c])
);

export function getPhoneCountry(iso: string | null | undefined): PhoneCountry | null {
  if (!iso) return null;
  return COUNTRY_BY_ISO.get(iso.toUpperCase()) ?? null;
}

/** Calling code (digits) → supported countries sharing it (e.g. 7 → RU, KZ). */
export const CALLING_CODE_TO_COUNTRIES: Map<string, PhoneCountry[]> = (() => {
  const map = new Map<string, PhoneCountry[]>();
  for (const country of PHONE_COUNTRIES) {
    const list = map.get(country.callingCode) ?? [];
    list.push(country);
    map.set(country.callingCode, list);
  }
  return map;
})();