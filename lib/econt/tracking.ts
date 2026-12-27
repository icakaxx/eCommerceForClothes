import 'server-only';

import { econtPost } from '@/lib/econt/client';
import { resolveNormalizedDeliveryStatus } from '@/lib/econt/status-resolve';
import type { ShipmentStatusEntry } from '@/lib/econt/types';
import { parseEcontTimestamp } from '@/lib/econt/timestamps';

export { parseEcontTimestamp } from '@/lib/econt/timestamps';

export async function fetchShipmentStatuses(shipmentNumbers: string[]) {
  const { data } = await econtPost<{ shipmentStatuses?: ShipmentStatusEntry[] }>(
    'Shipments/ShipmentService.getShipmentStatuses.json',
    { shipmentNumbers }
  );
  return data.shipmentStatuses ?? [];
}

export function mapStatusRow(
  row: ShipmentStatusEntry,
  context?: {
    receiverSnapshot?: unknown;
    orderEcontOffice?: string | null;
  }
) {
  const status = row.status;
  if (!status) {
    return {
      error: row.error?.message ?? 'No status',
      normalized: 'unknown' as const,
    };
  }
  const normalized = resolveNormalizedDeliveryStatus({
    rawStatus: status.shortDeliveryStatus ?? status.shortDeliveryStatusEn,
    trackingEvents: status.trackingEvents,
    receiverSnapshot: context?.receiverSnapshot,
    orderEcontOffice: context?.orderEcontOffice,
  });
  return {
    shipmentNumber: status.shipmentNumber,
    rawStatus: status.shortDeliveryStatus ?? status.shortDeliveryStatusEn ?? null,
    normalized,
    pdfURL: status.pdfURL,
    collectedAmount: status.cdCollectedAmount ?? null,
    collectedCurrency: status.cdCollectedCurrency ?? null,
    collectedAt: parseEcontTimestamp(status.cdCollectedTime),
    paidAmount: status.cdPaidAmount ?? null,
    paidCurrency: status.cdPaidCurrency ?? null,
    paidAt: parseEcontTimestamp(status.cdPaidTime),
    totalPrice: status.totalPrice ?? null,
    senderDueAmount: status.senderDueAmount ?? null,
    receiverDueAmount: status.receiverDueAmount ?? null,
    deliveryTime: parseEcontTimestamp(status.deliveryTime),
    expectedDeliveryDate: parseEcontTimestamp(status.expectedDeliveryDate),
    trackingEvents: status.trackingEvents ?? [],
  };
}
