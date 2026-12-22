import 'server-only';

/** Default MODABOX COD payout account (Econt Financial Services — ECFE in IBAN). */
export const DEFAULT_COD_PAYOUT_IBAN = 'BG29ECFE40141036021600';
export const ECONT_FINANCIAL_SERVICES_BIC = 'ECFEBG22';

export type CodPayOptionsBank = {
  method: 'bank';
  IBAN: string;
  BIC: string;
  bankCurrency: string;
  payDays: number[];
};

export function normalizeIban(iban: string): string {
  return iban.replace(/\s+/g, '').toUpperCase();
}

/** Derives BIC from Bulgarian IBAN bank code (positions 5–8). Known codes only. */
export function bicForBulgarianIban(iban: string): string | null {
  const normalized = normalizeIban(iban);
  if (!/^BG\d{2}[A-Z]{4}/.test(normalized)) return null;
  const bankCode = normalized.slice(4, 8);
  if (bankCode === 'ECFE') return ECONT_FINANCIAL_SERVICES_BIC;
  return null;
}

function parsePayDays(raw: string | undefined): number[] {
  const source = (raw ?? '1').trim();
  const days = source
    .split(/[,\s]+/)
    .map((part) => parseInt(part, 10))
    .filter((n) => Number.isFinite(n) && n > 0);
  return days.length > 0 ? days : [1];
}

/**
 * Econt docs: https://www.econt.com/developers/39-nalozhen-platezh.html
 * JSON: cdAmount, cdCurrency, and either cdPayOptionsTemplate or cdPayOptions (method bank + IBAN + BIC + payDays).
 */
export function resolveCodPayoutForLabel(): Record<string, unknown> {
  const template = process.env.ECONT_CD_PAY_OPTIONS_TEMPLATE?.trim();
  if (template) {
    return { cdPayOptionsTemplate: template };
  }

  const iban = normalizeIban(process.env.ECONT_CD_IBAN?.trim() || DEFAULT_COD_PAYOUT_IBAN);
  const bic = (
    process.env.ECONT_CD_BIC?.trim() ||
    bicForBulgarianIban(iban) ||
    ''
  ).toUpperCase();
  if (!bic) {
    throw new Error(
      'Set ECONT_CD_BIC for bank COD payout (could not derive BIC from IBAN).'
    );
  }

  const bankCurrency = (process.env.ECONT_CD_BANK_CURRENCY?.trim() || 'EUR').toUpperCase();
  const payDays = parsePayDays(process.env.ECONT_CD_PAY_DAYS);

  const cdPayOptions: CodPayOptionsBank = {
    method: 'bank',
    IBAN: iban,
    BIC: bic,
    bankCurrency,
    payDays,
  };

  return { cdPayOptions };
}

/** Extra `services` fields for LabelService.createLabel when COD amount > 0. */
export function codPayoutServicesExtras(codAmount: number): Record<string, unknown> {
  if (!(codAmount > 0)) return {};
  return resolveCodPayoutForLabel();
}