import 'server-only';

export type SmsEventType =
  | 'accepted'
  | 'arrived_office'
  | 'dwell_day_1'
  | 'dwell_day_2'
  | 'dwell_day_3'
  | 'report'
  | 'test';

export const SMS_MILESTONE_TYPES: SmsEventType[] = [
  'accepted',
  'arrived_office',
  'dwell_day_1',
  'dwell_day_2',
  'dwell_day_3',
];

export const SMS_TEST_ALLOWLIST = ['+359879119936', '+359879191128'] as const;

export const SMS_TEST_FIXTURE_OFFICE = 'Ловеч Пазара';

export function smsGatewayConfig() {
  return {
    baseUrl: (process.env.SMS_GATEWAY_BASE_URL || 'https://api.sms-gate.app/3rdparty/v1').replace(
      /\/$/,
      ''
    ),
    username: process.env.SMS_GATEWAY_USERNAME?.trim() || '',
    password: process.env.SMS_GATEWAY_PASSWORD?.trim() || '',
    deviceId: process.env.SMS_GATEWAY_DEVICE_ID?.trim() || '',
    simNumber: Number(process.env.SMS_GATEWAY_SIM_NUMBER || '2'),
    enabled: process.env.SMS_ENABLED === 'true',
    testMode: process.env.SMS_TEST_MODE !== 'false',
    timezone: process.env.SMS_TIMEZONE?.trim() || 'Europe/Sofia',
  };
}

export function smsGatewayMissingEnv(): string[] {
  const cfg = smsGatewayConfig();
  const missing: string[] = [];
  if (!cfg.username) missing.push('SMS_GATEWAY_USERNAME');
  if (!cfg.password) missing.push('SMS_GATEWAY_PASSWORD');
  if (!cfg.deviceId) missing.push('SMS_GATEWAY_DEVICE_ID');
  return missing;
}

export function isSmsGatewayConfigured(): boolean {
  return smsGatewayMissingEnv().length === 0;
}

/** Automatic production SMS: requires SMS_ENABLED=true and gateway credentials. */
export function isSmsSendAllowed(): boolean {
  return process.env.SMS_ENABLED === 'true' && isSmsGatewayConfigured();
}