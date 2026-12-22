import { describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));

import { buildLabelPayload } from '@/lib/econt/labels';
import { econtPost } from '@/lib/econt/client';
import { toStructuredError } from '@/lib/econt/errors';
import { DEFAULT_COD_PAYOUT_IBAN, ECONT_FINANCIAL_SERVICES_BIC } from '@/lib/econt/cod-payout';

const live = Boolean(process.env.ECONT_USERNAME && process.env.ECONT_PASSWORD);

function basePayload() {
  const payload = buildLabelPayload({
    mode: 'validate',
    sender: { name: 'Modabox Test', phones: ['0879000000'], officeCode: '1111' },
    receiver: {
      name: 'Test Receiver',
      phones: ['0888123456'],
      deliveryType: 'office',
      officeCode: '2222',
    },
    draft: { packageCount: 1, weight: 1, payAfterAccept: true, payAfterTest: true },
    codAmount: 10,
    deliveryPayer: 'receiver',
  });
  return payload as Record<string, unknown>;
}

async function tryValidate(name: string, payload: Record<string, unknown>) {
  try {
    await econtPost('Shipments/LabelService.createLabel.json', payload);
    return { name, ok: true as const, status: 200 };
  } catch (err) {
    const e = toStructuredError(err);
    return { name, ok: false as const, status: e.httpStatus, message: e.message };
  }
}

describe.runIf(live)('Econt live validate (set ECONT_* in env)', () => {
  it('compares COD payload variants (offices are placeholders)', async () => {
    const withBank = basePayload();
    const label = withBank.label as Record<string, unknown>;
    const services = label.services as Record<string, unknown>;

    const withoutBank = basePayload();
    const s2 = (withoutBank.label as Record<string, unknown>).services as Record<string, unknown>;
    delete s2.cdPayOptions;

    const templateOnly = basePayload();
    const s3 = (templateOnly.label as Record<string, unknown>).services as Record<string, unknown>;
    delete s3.cdPayOptions;
    s3.cdPayOptionsTemplate = 'default';

    const bankMinimal = basePayload();
    const s4 = (bankMinimal.label as Record<string, unknown>).services as Record<string, unknown>;
    s4.cdPayOptions = {
      method: 'bank',
      IBAN: DEFAULT_COD_PAYOUT_IBAN,
      BIC: ECONT_FINANCIAL_SERVICES_BIC,
      bankCurrency: 'EUR',
      payDays: 1,
    };

    const results = await Promise.all([
      tryValidate('withBank (current)', withBank),
      tryValidate('withoutBank', withoutBank),
      tryValidate('templateOnly', templateOnly),
      tryValidate('bankMinimal payDays number', bankMinimal),
    ]);

    console.table(results);
    console.log('current services:', JSON.stringify(services, null, 2));

    // At least one variant should not be Econt 517 if credentials work.
    expect(results.some((r) => r.ok || (r.status !== 517 && r.status !== undefined))).toBe(true);
  });
});