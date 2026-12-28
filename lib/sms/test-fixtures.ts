import { SMS_TEST_FIXTURE_OFFICE } from '@/lib/sms/config';
import type { ShipmentSmsContext } from '@/lib/sms/shipment-context';

export function syntheticTestContext(): ShipmentSmsContext {
  return {
    shipmentId: '00000000-0000-4000-8000-000000000099',
    orderId: 'TEST-ORDER',
    shipmentNumber: '1055000000000',
    normalized: 'in_office',
    receiverSnapshot: {},
    officeName: SMS_TEST_FIXTURE_OFFICE,
    officeDwellStartedAt: new Date().toISOString(),
    phoneE164: '+359879119936',
    customerName: 'Тест Клиент',
    productsLine: 'Dolce & Gabbana – черен комплект, размер L',
    codAmount: 59,
    shippingAmount: 4.53,
    totalDue: 63.53,
    receiverPaysShipping: true,
    isOfficeDelivery: true,
  };
}