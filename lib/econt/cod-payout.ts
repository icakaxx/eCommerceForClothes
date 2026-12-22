import 'server-only';

/** Default MODABOX COD payout account (Econt Financial Services — ECFE in IBAN). */
export const DEFAULT_COD_PAYOUT_IBAN = 'BG29ECFE40141036021600';
export const ECONT_FINANCIAL_SERVICES_BIC = 'ECFEBG22';

export type CodPayoutSender = {
  name: string;
  phones: string[];
};

export type CodPayOptionsBank = {
  method: 'bank';
  client: { name: string; phones: string[] };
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

export type CodPayoutMode = 'none' | 'template' | 'bank';

export function getCodPayoutMode(): CodPayoutMode {
  const explicit = process.env.ECONT_COD_PAYOUT_MODE?.trim().toLowerCase();
  if (explicit === 'none' || explicit === 'off' || explicit === 'false') return 'none';
  if (explicit === 'template') return 'template';
  if (explicit === 'bank' || explicit === 'inline' || explicit === 'inline-bank') return 'bank';
  if (process.env.ECONT_CD_PAY_OPTIONS_TEMPLATE?.trim()) return 'template';
  return 'bank';
}

/**
 * Econt docs: https://www.econt.com/developers/39-nalozhen-platezh.html
 * JSON: cdAmount, cdCurrency, and either cdPayOptionsTemplate or cdPayOptions (method bank + IBAN + BIC + payDays).
 *
 * Default mode is `none`: inline bank cdPayOptions returns HTTP 517 until the IBAN/agreement is active on the Econt account.
 */
export function resolveCodPayoutForLabel(sender?: CodPayoutSender): Record<string, unknown> {
  const mode = getCodPayoutMode();
  if (mode === 'none') return {};

  const template = process.env.ECONT_CD_PAY_OPTIONS_TEMPLATE?.trim();
  if (mode === 'template') {
    if (!template) {
      throw new Error('ECONT_CD_PAY_OPTIONS_TEMPLATE is required when ECONT_COD_PAYOUT_MODE=template');
    }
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
  if (!['EUR', 'RON'].includes(bankCurrency)) {
    throw new Error('ECONT_CD_BANK_CURRENCY must be EUR or RON for Econt bank COD payout.');
  }
  const payDays = parsePayDays(process.env.ECONT_CD_PAY_DAYS);

  const clientName = sender?.name?.trim() || process.env.ECONT_CD_CLIENT_NAME?.trim() || '';
  const clientPhones =
    sender?.phones?.filter(Boolean) ??
    (process.env.ECONT_CD_CLIENT_PHONE?.trim() ? [process.env.ECONT_CD_CLIENT_PHONE.trim()] : []);
  if (!clientName || clientPhones.length === 0) {
    throw new Error(
      'Bank COD payout requires sender name and phone on the label (or ECONT_CD_CLIENT_NAME / ECONT_CD_CLIENT_PHONE).'
    );
  }

  const cdPayOptions: CodPayOptionsBank = {
    method: 'bank',
    client: { name: clientName, phones: clientPhones },
    IBAN: iban,
    BIC: bic,
    bankCurrency,
    payDays,
  };

  return { cdPayOptions };
}

/** Extra `services` fields for LabelService.createLabel when COD amount > 0. */
export function codPayoutServicesExtras(
  codAmount: number,
  sender?: CodPayoutSender
): Record<string, unknown> {
  if (!(codAmount > 0)) return {};
  return resolveCodPayoutForLabel(sender);
}