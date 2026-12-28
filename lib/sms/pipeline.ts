import 'server-only';

import type { SmsSettingsRow } from '@/lib/sms/settings';
import { SMS_TEST_ALLOWLIST } from '@/lib/sms/config';
import { toE164 } from '@/lib/phone/phone-utils';

/**
 * Server-side precedence:
 * 1. SMS_ENABLED !== 'true' → no automatic cron pipeline (eligibility, customer/admin auto SMS).
 * 2. sms_settings.master_enabled === false → pipeline off even if env is true.
 * 3. test_mode / SMS_TEST_MODE → enqueue/send only allowlisted E.164 numbers.
 * Manual admin test API is separate and gated by test_send_enabled.
 */
export function isSmsEnvKillSwitchOff(): boolean {
  return process.env.SMS_ENABLED !== 'true';
}

export function isAutomaticSmsPipelineActive(settings: SmsSettingsRow): boolean {
  if (isSmsEnvKillSwitchOff()) return false;
  return settings.master_enabled === true;
}

export function resolveProductionPhone(
  phoneRaw: string | null | undefined,
  settings: SmsSettingsRow
): string | null {
  if (!phoneRaw?.trim()) return null;
  const e164 = toE164(phoneRaw.trim());
  if (!e164) return null;
  const forceTest =
    settings.test_mode === true || process.env.SMS_TEST_MODE !== 'false';
  if (forceTest) {
    return SMS_TEST_ALLOWLIST.includes(e164 as (typeof SMS_TEST_ALLOWLIST)[number])
      ? e164
      : null;
  }
  if (
    SMS_TEST_ALLOWLIST.includes(e164 as (typeof SMS_TEST_ALLOWLIST)[number]) &&
    process.env.SMS_TEST_MODE === 'false' &&
    settings.test_mode === false
  ) {
    return e164;
  }
  return e164;
}