import {
  DEFAULT_COD_PAYOUT_IBAN,
  ECONT_FINANCIAL_SERVICES_BIC,
  bicForBulgarianIban,
  normalizeIban,
  type CodPayoutSender,
} from '@/lib/econt/cod-payout-constants';

export type CodPayoutMethod = 'bank' | 'office';

export type EcontCodPayoutSettings = {
  method: CodPayoutMethod;
  iban: string;
  bic: string;
  bankCurrency: 'EUR' | 'RON';
  payDays: number[];
  officeCode: string | null;
  officeName: string | null;
  cityId: number | null;
  cityName: string | null;
  updatedAt: string | null;
};

export type EcontCodPayoutSettingsInput = {
  method: CodPayoutMethod;
  iban?: string;
  bic?: string;
  bankCurrency?: 'EUR' | 'RON';
  payDays?: number[];
  officeCode?: string | null;
  officeName?: string | null;
  cityId?: number | null;
  cityName?: string | null;
};

const DEFAULT_PAY_DAYS = [1];

export function defaultEcontCodPayoutSettings(): EcontCodPayoutSettings {
  return {
    method: 'bank',
    iban: DEFAULT_COD_PAYOUT_IBAN,
    bic: ECONT_FINANCIAL_SERVICES_BIC,
    bankCurrency: 'EUR',
    payDays: DEFAULT_PAY_DAYS,
    officeCode: null,
    officeName: null,
    cityId: null,
    cityName: null,
    updatedAt: null,
  };
}

export function settingsFromEnvFallback(): EcontCodPayoutSettings {
  const base = defaultEcontCodPayoutSettings();
  const mode = process.env.ECONT_COD_PAYOUT_MODE?.trim().toLowerCase();
  if (mode === 'none' || mode === 'office') {
    return { ...base, method: 'office' };
  }
  const iban = process.env.ECONT_CD_IBAN?.trim();
  const bic = process.env.ECONT_CD_BIC?.trim();
  const currency = process.env.ECONT_CD_BANK_CURRENCY?.trim().toUpperCase();
  return {
    ...base,
    method: 'bank',
    iban: iban ? normalizeIban(iban) : base.iban,
    bic: bic || base.bic,
    bankCurrency: currency === 'RON' ? 'RON' : 'EUR',
  };
}

export type CodPayoutSettingsDbRow = {
  method: string;
  iban: string;
  bic: string;
  bank_currency: string;
  pay_days: number[] | null;
  office_code: string | null;
  office_name: string | null;
  city_id: number | null;
  city_name: string | null;
  updated_at: string;
};

export function rowToCodPayoutSettings(row: CodPayoutSettingsDbRow): EcontCodPayoutSettings {
  const method: CodPayoutMethod = row.method === 'office' ? 'office' : 'bank';
  const payDays =
    Array.isArray(row.pay_days) && row.pay_days.length > 0
      ? row.pay_days.filter((n) => Number.isFinite(n) && n > 0)
      : DEFAULT_PAY_DAYS;
  const bankCurrency = row.bank_currency === 'RON' ? 'RON' : 'EUR';
  return {
    method,
    iban: normalizeIban(row.iban || DEFAULT_COD_PAYOUT_IBAN),
    bic: (row.bic || ECONT_FINANCIAL_SERVICES_BIC).toUpperCase(),
    bankCurrency,
    payDays: payDays.length ? payDays : DEFAULT_PAY_DAYS,
    officeCode: row.office_code?.trim() || null,
    officeName: row.office_name?.trim() || null,
    cityId: row.city_id ?? null,
    cityName: row.city_name?.trim() || null,
    updatedAt: row.updated_at ?? null,
  };
}

export function validateCodPayoutSettingsInput(input: EcontCodPayoutSettingsInput): string | null {
  if (input.method === 'bank') {
    const iban = normalizeIban(input.iban ?? '');
    if (!/^BG\d{2}[A-Z0-9]+$/.test(iban) || iban.length !== 22) {
      return 'Въведете валиден български IBAN (22 символа).';
    }
    const bic = (input.bic?.trim() || bicForBulgarianIban(iban) || '').toUpperCase();
    if (!bic) return 'Липсва BIC код за банката.';
    if (input.bankCurrency && !['EUR', 'RON'].includes(input.bankCurrency)) {
      return 'Валутата за банково изплащане трябва да е EUR или RON.';
    }
    return null;
  }
  if (!input.officeCode?.trim()) {
    return 'Изберете офис на Еконт, в който да получавате наложен платеж в брой.';
  }
  return null;
}

export function codPayoutExtrasFromSettings(
  codAmount: number,
  sender: CodPayoutSender,
  settings: EcontCodPayoutSettings
): Record<string, unknown> {
  if (!(codAmount > 0)) return {};

  const clientName = sender.name?.trim() ?? '';
  const clientPhones = sender.phones?.filter(Boolean) ?? [];
  if (!clientName || clientPhones.length === 0) {
    throw new Error('Липсва име или телефон на подателя за наложен платеж.');
  }
  const client = { name: clientName, phones: clientPhones };

  if (settings.method === 'office') {
    const officeCode = settings.officeCode?.trim() || sender.officeCode?.trim();
    if (!officeCode) {
      throw new Error('Изберете офис за получаване на наложен платеж в настройките.');
    }
    return {
      cdPayOptions: {
        method: 'office',
        officeCode,
        client,
      },
    };
  }

  return {
    cdPayOptions: {
      method: 'bank',
      client,
      IBAN: settings.iban,
      BIC: settings.bic,
      bankCurrency: settings.bankCurrency,
      payDays: settings.payDays,
    },
  };
}