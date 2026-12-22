import { afterEach, describe, expect, it, vi } from 'vitest';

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
  afterEach(() => {
    vi.unstubAllEnvs();
  });
  it('nomenclatures responds', async () => {
    const { data } = await econtPost<{ cities?: unknown[] }>(
      'Nomenclatures/NomenclaturesService.getCities.json',
      { countryCode: 'BGR' }
    );
    expect((data.cities ?? []).length).toBeGreaterThan(0);
  });

  it('validate with real office codes from nomenclatures', async () => {
    const { data: citiesData } = await econtPost<{ cities?: Array<{ id: number; name: string }> }>(
      'Nomenclatures/NomenclaturesService.getCities.json',
      { countryCode: 'BGR' }
    );
    const lovech =
      citiesData.cities?.find((c) => c.name.toLowerCase().includes('ловеч')) ??
      citiesData.cities?.[0];
    expect(lovech?.id).toBeTruthy();

    const { data: officesData } = await econtPost<{ offices?: Array<{ code: string; name: string }> }>(
      'Nomenclatures/NomenclaturesService.getOffices.json',
      { countryCode: 'BGR', cityID: lovech!.id }
    );
    const office = officesData.offices?.[0];
    expect(office?.code).toBeTruthy();

    function payloadFor(codPayOptions: Record<string, unknown> | null) {
      const payload = buildLabelPayload({
        mode: 'validate',
        sender: { name: 'Modabox Test', phones: ['0879000000'], officeCode: office!.code },
        receiver: {
          name: 'Test Receiver',
          phones: ['0888123456'],
          deliveryType: 'office',
          officeCode: office!.code,
        },
        draft: { packageCount: 1, weight: 1, payAfterAccept: true, payAfterTest: true },
        codAmount: 10,
        deliveryPayer: 'receiver',
      }) as Record<string, unknown>;
      const services = (payload.label as Record<string, unknown>).services as Record<string, unknown>;
      if (codPayOptions === null) {
        delete services.cdPayOptions;
      } else if (codPayOptions) {
        services.cdPayOptions = codPayOptions;
      }
      return payload;
    }

    const withoutBank = payloadFor(null);

    vi.stubEnv('ECONT_COD_PAYOUT_MODE', 'bank');
    const withBankEur = buildLabelPayload({
      mode: 'validate',
      sender: { name: 'Нейко Илиев', phones: ['0878607525'], officeCode: office!.code },
      receiver: {
        name: 'Test Receiver',
        phones: ['0888123456'],
        deliveryType: 'office',
        officeCode: office!.code,
      },
      draft: { packageCount: 1, weight: 1, payAfterAccept: true, payAfterTest: true },
      codAmount: 10,
      deliveryPayer: 'receiver',
    }) as Record<string, unknown>;

    const results = await Promise.all([
      tryValidate('realOffices+withoutBank', withoutBank),
      tryValidate('realOffices+withBank EUR+client', withBankEur),
    ]);
    console.table(results);

    expect(results[0]?.ok).toBe(true);
  });

});