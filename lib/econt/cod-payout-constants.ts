export type CodPayoutSender = {
  name: string;
  phones: string[];
  officeCode?: string;
};

/** Default MODABOX COD payout account (Econt Financial Services — ECFE in IBAN). */
export const DEFAULT_COD_PAYOUT_IBAN = 'BG29ECFE40141036021600';
export const ECONT_FINANCIAL_SERVICES_BIC = 'ECFEBG22';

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