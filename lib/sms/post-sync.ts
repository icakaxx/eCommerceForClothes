import 'server-only';

import { evaluateSmsEligibilityForShipment } from '@/lib/sms/eligibility';
import { getSmsSettings } from '@/lib/sms/settings';
import { isAutomaticSmsPipelineActive } from '@/lib/sms/pipeline';

/** Fire-and-forget SMS eligibility after Econt tracking sync (no extra Econt API calls). */
export async function onShipmentTrackingSynced(shipmentId: string): Promise<void> {
  try {
    const settings = await getSmsSettings();
    if (!isAutomaticSmsPipelineActive(settings)) return;
    await evaluateSmsEligibilityForShipment(shipmentId);
  } catch (err) {
    console.warn('[sms] post-sync eligibility failed', shipmentId, err);
  }
}