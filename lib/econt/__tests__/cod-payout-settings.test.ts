import { describe, expect, it, vi } from 'vitest';

import {
  codPayoutExtrasFromSettings,
  defaultEcontCodPayoutSettings,
  validateCodPayoutSettingsInput,
} from '@/lib/econt/cod-payout-settings.shared';
import { DEFAULT_COD_PAYOUT_IBAN, ECONT_FINANCIAL_SERVICES_BIC } from '@/lib/econt/cod-payout-constants';

const sender = {
  name: 'Нейко Илиев',
  phones: ['0878607525'],
  officeCode: '1234',
};

describe('cod-payout-settings', () => {
  it('builds bank cdPayOptions with client', () => {
    const settings = defaultEcontCodPayoutSettings();
    expect(codPayoutExtrasFromSettings(50, sender, settings)).toEqual({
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

  it('builds office cdPayOptions', () => {
    const extras = codPayoutExtrasFromSettings(50, sender, {
      ...defaultEcontCodPayoutSettings(),
      method: 'office',
      officeCode: '5503',
    });
    expect(extras).toEqual({
      cdPayOptions: {
        method: 'office',
        officeCode: '5503',
        client: { name: 'Нейко Илиев', phones: ['0878607525'] },
      },
    });
  });

  it('validates office requires office code', () => {
    expect(validateCodPayoutSettingsInput({ method: 'office' })).toMatch(/офис/i);
  });
});