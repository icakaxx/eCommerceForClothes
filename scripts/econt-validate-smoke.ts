import { buildLabelPayload } from '@/lib/econt/labels';
import { econtPost } from '@/lib/econt/client';
import { toStructuredError } from '@/lib/econt/errors';

async function main() {
  const payload = buildLabelPayload({
    mode: 'validate',
    sender: { name: 'Test Sender', phones: ['0879000000'], officeCode: '1111' },
    receiver: {
      name: 'Test Receiver',
      phones: ['+359888123456'],
      deliveryType: 'office',
      officeCode: '2222',
    },
    draft: { packageCount: 1, weight: 1, payAfterAccept: true, payAfterTest: true },
    codAmount: 10,
    deliveryPayer: 'receiver',
  });

  console.log('services:', JSON.stringify((payload.label as { services?: unknown }).services, null, 2));

  try {
    const { data } = await econtPost('Shipments/LabelService.createLabel.json', payload as Record<string, unknown>);
    console.log('OK', JSON.stringify(data).slice(0, 600));
  } catch (err) {
    const e = toStructuredError(err);
    console.error('FAIL', e.code, e.httpStatus, e.title, e.message);
    if (err && typeof err === 'object' && 'raw' in err) {
      console.error('raw:', JSON.stringify((err as { raw: unknown }).raw).slice(0, 1200));
    }
  }
}

main();