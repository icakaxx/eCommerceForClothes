import 'server-only';

import { evaluateSmsEligibilityForShipment } from '@/lib/sms/eligibility';

/** Fire-and-forget SMS eligibility after Econt tracking sync (no extra Econt API calls). */
export async function onShipmentTrackingSynced(shipmentId: string): Promise<void> {
  try {
    await evaluateSmsEligibilityForShipment(shipmentId);
  } catch (err) {
    console.warn('[sms] post-sync eligibility failed', shipmentId, err);
  }
}