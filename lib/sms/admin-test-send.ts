import 'server-only';

import { SMS_TEST_ALLOWLIST, type SmsEventType } from '@/lib/sms/config';
import { syntheticTestContext } from '@/lib/sms/test-fixtures';
import { renderSmsForEvent, renderReportTemplate } from '@/lib/sms/shipment-context';
import { enqueueSmsMessage } from '@/lib/sms/outbox';
import { gatewaySendMessage } from '@/lib/sms/gateway';
import { getSmsSettings } from '@/lib/sms/settings';
import { formatMoneyEur } from '@/lib/sms/template-render';
import { supabaseAdmin } from '@/lib/supabase/admin';
import { toE164 } from '@/lib/phone/phone-utils';

export async function sendAdminTestSms(params: {
  template: SmsEventType | 'report';
  phones: string[];
}): Promise<Array<{ phone: string; ok: boolean; error?: string; messageId?: string }>> {
  const settings = await getSmsSettings();
  const testSendAllowed =
    settings.test_send_enabled ||
    process.env.SMS_TEST_SEND_ENABLED === 'true' ||
    (settings.test_mode && process.env.SMS_TEST_MODE !== 'false');
  if (!testSendAllowed) {
    throw new Error('TEST_SEND_DISABLED');
  }

  const normalized = params.phones
    .map((p) => toE164(p))
    .filter((p): p is string => Boolean(p));
  for (const p of normalized) {
    if (!SMS_TEST_ALLOWLIST.includes(p as (typeof SMS_TEST_ALLOWLIST)[number])) {
      throw new Error('PHONE_NOT_ALLOWLISTED');
    }
  }

  const results: Array<{ phone: string; ok: boolean; error?: string; messageId?: string }> = [];
  const ctx = syntheticTestContext();

  for (const phone of normalized) {
    let body: string;
    let templateType: string;
    let version: number;
    let eventType: SmsEventType;

    if (params.template === 'report') {
      const reportCtx = {
        report_date: '28.12.2026',
        report_time: '19:00',
        sent_today: '25',
        received_today: '18',
        cod_delivered_today: formatMoneyEur(1245),
        cod_pending: formatMoneyEur(850),
        cod_collected_unpaid_today: formatMoneyEur(620),
        dwell_day_1: '8',
        dwell_day_2: '5',
        dwell_day_3: '3',
      };
      const rendered = await renderReportTemplate(reportCtx);
      body = rendered.body;
      templateType = 'report';
      version = rendered.version;
      eventType = 'report';
    } else {
      const rendered = await renderSmsForEvent(params.template, ctx);
      body = rendered.body;
      templateType = rendered.templateType;
      version = rendered.version;
      eventType = params.template;
    }

    const dedup = `test:${phone}:${eventType}:${Date.now()}`;
    const enq = await enqueueSmsMessage({
      dedupKey: dedup,
      recipientCycleId: null,
      shipmentId: null,
      orderId: null,
      shipmentNumber: null,
      eventType,
      mode: 'test',
      phoneE164: phone,
      renderedBody: body,
      templateType,
      templateVersion: version,
      contextSnapshot: { test: true },
    });

    if (!enq.id) {
      results.push({ phone, ok: false, error: 'duplicate' });
      continue;
    }

    const send = await gatewaySendMessage({ phoneE164: phone, text: body });
    const now = new Date().toISOString();
    await supabaseAdmin
      .from('sms_messages')
      .update({
        status: send.ok ? 'submitted' : 'failed',
        provider_error: send.error ?? null,
        gateway_message_id: send.gatewayId,
        submitted_at: now,
        sent_at: send.ok ? now : null,
        updated_at: now,
      })
      .eq('id', enq.id);

    results.push({
      phone,
      ok: send.ok,
      error: send.error,
      messageId: enq.id,
    });
  }

  return results;
}