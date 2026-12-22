import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));

import {
  DEFAULT_COD_PAYOUT_IBAN,
  ECONT_FINANCIAL_SERVICES_BIC,
  bicForBulgarianIban,
  normalizeIban,
  resolveCodPayoutForLabel,
} from '@/lib/econt/cod-payout';

describe('cod-payout', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('normalizes IBAN', () => {
    expect(normalizeIban('bg29 ecfe 4014 1036 0216 00')).toBe(DEFAULT_COD_PAYOUT_IBAN);
  });

  it('derives BIC for Econt Financial Services IBAN', () => {
    expect(bicForBulgarianIban(DEFAULT_COD_PAYOUT_IBAN)).toBe(ECONT_FINANCIAL_SERVICES_BIC);
  });

  it('omits payout options when mode=none', () => {
    vi.stubEnv('ECONT_COD_PAYOUT_MODE', 'none');
    expect(resolveCodPayoutForLabel()).toEqual({});
  });

  it('sends bank cdPayOptions when mode=bank', () => {
    vi.stubEnv('ECONT_COD_PAYOUT_MODE', 'bank');
    expect(
      resolveCodPayoutForLabel({ name: 'Нейко Илиев', phones: ['0878607525'] })
    ).toEqual({
      cdPayOptions: {
        method: 'bank',
        client: { name: 'Нейко Илиев', phones: ['0878607525'] },
        IBAN: DEFAULT_COD_PAYOUT_IBAN,
        BIC: ECONT_FINANCIAL_SERVICES_BIC,
        bankCurrency: 'EUR',
        payDays: [1],
      },
    });
  });

  it('prefers cdPayOptionsTemplate when set', () => {
    vi.stubEnv('ECONT_CD_PAY_OPTIONS_TEMPLATE', 'my-template');
    expect(resolveCodPayoutForLabel()).toEqual({ cdPayOptionsTemplate: 'my-template' });
  });

  it('allows overriding IBAN, BIC, currency and pay days via env', () => {
    vi.stubEnv('ECONT_COD_PAYOUT_MODE', 'bank');
    vi.stubEnv('ECONT_CD_IBAN', 'BG38UNCR70004623123649');
    vi.stubEnv('ECONT_CD_BIC', 'UNCRBGSF');
    vi.stubEnv('ECONT_CD_BANK_CURRENCY', 'EUR');
    vi.stubEnv('ECONT_CD_PAY_DAYS', '2, 3');
    expect(
      resolveCodPayoutForLabel({ name: 'Modabox', phones: ['0888123456'] })
    ).toEqual({
      cdPayOptions: {
        method: 'bank',
        client: { name: 'Modabox', phones: ['0888123456'] },
        IBAN: 'BG38UNCR70004623123649',
        BIC: 'UNCRBGSF',
        bankCurrency: 'EUR',
        payDays: [2, 3],
      },
    });
  });
});