import 'server-only';

import { supabaseAdmin } from '@/lib/supabase/admin';
import { DEFAULT_TEMPLATE_BODIES } from '@/lib/sms/template-defaults';
import { smsGatewayConfig, type SmsEventType } from '@/lib/sms/config';

export type SmsSettingsRow = {
  master_enabled: boolean;
  test_mode: boolean;
  test_send_enabled: boolean;
  template_accepted_enabled: boolean;
  template_arrived_enabled: boolean;
  template_dwell_1_enabled: boolean;
  template_dwell_2_enabled: boolean;
  template_dwell_3_enabled: boolean;
  daily_report_enabled: boolean;
  send_window_start: string;
  send_window_end: string;
  daily_sms_limit: number;
  activation_watermark: string | null;
  daily_report_time: string;
  reminder_time: string;
  holiday_dates: string[];
  admin_report_phones: string[];
};

export async function ensureSmsTemplatesSeeded(): Promise<void> {
  for (const [template_type, body] of Object.entries(DEFAULT_TEMPLATE_BODIES)) {
    const { data } = await supabaseAdmin
      .from('sms_templates')
      .select('id')
      .eq('template_type', template_type)
      .maybeSingle();
    if (!data) {
      await supabaseAdmin.from('sms_templates').insert({ template_type, body, enabled: true });
    }
  }
}

export async function getSmsSettings(): Promise<SmsSettingsRow> {
  const { data, error } = await supabaseAdmin.from('sms_settings').select('*').eq('id', 1).single();
  if (error || !data) {
    const env = smsGatewayConfig();
    return {
      master_enabled: env.enabled,
      test_mode: env.testMode,
      test_send_enabled:
        process.env.SMS_TEST_SEND_ENABLED === 'true' ||
        (process.env.SMS_TEST_MODE !== 'false' && process.env.SMS_TEST_SEND_ENABLED !== 'false'),
      template_accepted_enabled: true,
      template_arrived_enabled: true,
      template_dwell_1_enabled: true,
      template_dwell_2_enabled: true,
      template_dwell_3_enabled: true,
      daily_report_enabled: true,
      send_window_start: '09:00',
      send_window_end: '20:00',
      daily_sms_limit: 500,
      activation_watermark: null,
      daily_report_time: '19:00',
      reminder_time: '10:00',
      holiday_dates: [],
      admin_report_phones: ['+359879119936', '+359879191128'],
    };
  }
  return {
    master_enabled: data.master_enabled,
    test_mode: data.test_mode,
    test_send_enabled: data.test_send_enabled,
    template_accepted_enabled: data.template_accepted_enabled,
    template_arrived_enabled: data.template_arrived_enabled,
    template_dwell_1_enabled: data.template_dwell_1_enabled,
    template_dwell_2_enabled: data.template_dwell_2_enabled,
    template_dwell_3_enabled: data.template_dwell_3_enabled,
    daily_report_enabled: data.daily_report_enabled,
    send_window_start: String(data.send_window_start).slice(0, 5),
    send_window_end: String(data.send_window_end).slice(0, 5),
    daily_sms_limit: data.daily_sms_limit,
    activation_watermark: data.activation_watermark,
    daily_report_time: String(data.daily_report_time).slice(0, 5),
    reminder_time: String(data.reminder_time ?? '10:00').slice(0, 5),
    holiday_dates: Array.isArray(data.holiday_dates) ? data.holiday_dates.map(String) : [],
    admin_report_phones: Array.isArray(data.admin_report_phones)
      ? data.admin_report_phones.map(String)
      : ['+359879119936', '+359879191128'],
  };
}

export function isTemplateEnabled(settings: SmsSettingsRow, event: SmsEventType): boolean {
  switch (event) {
    case 'accepted':
      return settings.template_accepted_enabled;
    case 'arrived_office':
      return settings.template_arrived_enabled;
    case 'dwell_day_1':
      return settings.template_dwell_1_enabled;
    case 'dwell_day_2':
      return settings.template_dwell_2_enabled;
    case 'dwell_day_3':
      return settings.template_dwell_3_enabled;
    case 'report':
      return settings.daily_report_enabled;
    case 'test':
      return true;
    default:
      return false;
  }
}

export async function countSmsSentTodayLocal(dateKey: string): Promise<number> {
  const start = `${dateKey}T00:00:00+02:00`;
  const end = `${dateKey}T23:59:59+02:00`;
  const { count } = await supabaseAdmin
    .from('sms_messages')
    .select('id', { count: 'exact', head: true })
    .in('status', ['submitted', 'sent', 'delivered'])
    .gte('sent_at', start)
    .lte('sent_at', end);
  return count ?? 0;
}