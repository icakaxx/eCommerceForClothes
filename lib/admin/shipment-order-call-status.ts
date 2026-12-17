import { normalizeOrderStatus } from '@/lib/admin-order-status';

/** Quick phone-confirmation statuses on /admin/shipments (maps to orders.status). */
export const SHIPMENT_CALL_STATUS_OPTIONS = [
  {
    value: 'pending',
    labelBg: 'За потвърждение',
    rowClass: 'border-gray-200 bg-white',
    fieldClass: 'border-gray-300 bg-white text-gray-800',
  },
  {
    value: 'confirmed',
    labelBg: 'Потвърдена',
    rowClass: 'border-emerald-200/90 bg-emerald-50/50',
    fieldClass: 'border-emerald-300 bg-emerald-50 text-emerald-900',
  },
  {
    value: 'no_answer',
    labelBg: 'Не вдига',
    rowClass: 'border-amber-200/80 bg-amber-50/40',
    fieldClass: 'border-amber-300 bg-amber-50 text-amber-950',
  },
  {
    value: 'forwarded',
    labelBg: 'Препратена',
    rowClass: 'border-violet-200/90 bg-violet-50/45',
    fieldClass: 'border-violet-300 bg-violet-50 text-violet-900',
  },
  {
    value: 'cancelled',
    labelBg: 'Отказана',
    rowClass: 'border-red-200/90 bg-red-50/50',
    fieldClass: 'border-red-300 bg-red-50 text-red-900',
  },
] as const;

export type ShipmentCallStatusValue = (typeof SHIPMENT_CALL_STATUS_OPTIONS)[number]['value'];

const CALL_STATUS_SET = new Set<string>(SHIPMENT_CALL_STATUS_OPTIONS.map((o) => o.value));

export function shipmentCallStatusSelectValue(orderStatus: string): ShipmentCallStatusValue {
  const n = normalizeOrderStatus(orderStatus);
  if (n === 'new') return 'pending';
  if (CALL_STATUS_SET.has(n)) return n as ShipmentCallStatusValue;
  return 'pending';
}

export function shipmentCallStatusFieldClass(orderStatus: string): string {
  const value = shipmentCallStatusSelectValue(orderStatus);
  return (
    SHIPMENT_CALL_STATUS_OPTIONS.find((o) => o.value === value)?.fieldClass ??
    SHIPMENT_CALL_STATUS_OPTIONS[0].fieldClass
  );
}

export function shipmentCallStatusRowClass(orderStatus: string): string {
  const value = shipmentCallStatusSelectValue(orderStatus);
  return (
    SHIPMENT_CALL_STATUS_OPTIONS.find((o) => o.value === value)?.rowClass ??
    SHIPMENT_CALL_STATUS_OPTIONS[0].rowClass
  );
}

export function orderRowSurfaceClass(params: {
  labelCreated: boolean;
  shipmentHighlight: 'latest' | 'created' | 'none';
  orderStatus: string;
}): string {
  if (params.labelCreated) {
    if (params.shipmentHighlight === 'latest') {
      return 'border-amber-300 bg-amber-50 ring-1 ring-amber-200/80';
    }
    if (params.shipmentHighlight === 'created') {
      return 'border-emerald-200 bg-emerald-50/80';
    }
    return 'border-gray-200 bg-white';
  }
  return shipmentCallStatusRowClass(params.orderStatus);
}