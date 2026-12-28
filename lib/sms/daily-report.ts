import 'server-only';

import { supabaseAdmin } from '@/lib/supabase/admin';
import { getSmsSettings, isTemplateEnabled } from '@/lib/sms/settings';
import { businessDwellDaysSince, sofiaLocalTime } from '@/lib/sms/business-calendar';
import { formatMoneyEur, type TemplateContext } from '@/lib/sms/template-render';
import { renderReportTemplate } from '@/lib/sms/shipment-context';
import { enqueueSmsMessage } from '@/lib/sms/outbox';
import { isAutomaticSmsPipelineActive } from '@/lib/sms/pipeline';
import { toE164 } from '@/lib/phone/phone-utils';

function todayBoundsSofia(dateKey: string): { start: string; end: string } {
  return {
    start: `${dateKey}T00:00:00+02:00`,
    end: `${dateKey}T23:59:59+02:00`,
  };
}

export async function maybeSendDailyAdminReport(now = new Date()): Promise<{
  sent: boolean;
  reason?: string;
}> {
  const settings = await getSmsSettings();
  if (!settings.daily_report_enabled || !isAutomaticSmsPipelineActive(settings)) {
    return { sent: false, reason: 'disabled' };
  }

  const local = sofiaLocalTime(now);
  const [rh, rm] = settings.daily_report_time.split(':').map(Number);
  if (local.hours !== rh || local.minutes !== rm) {
    return { sent: false, reason: 'not_report_time' };
  }

  const dedupBase = `admin_daily:${local.dateKey}`;
  const { data: existing } = await supabaseAdmin
    .from('sms_daily_reports')
    .select('id')
    .eq('dedup_key', `${dedupBase}:all`)
    .maybeSingle();
  if (existing) return { sent: false, reason: 'already_sent' };

  const bounds = todayBoundsSofia(local.dateKey);
  const { data: shipments } = await supabaseAdmin
    .from('econt_shipments')
    .select(
      'id, normalized_delivery_status, collected_cod_amount, paid_cod_amount, office_dwell_started_at, updated_at, last_sync_at'
    )
    .not('shipment_number', 'is', null);

  let sentToday = 0;
  let receivedToday = 0;
  let codDeliveredToday = 0;
  let codPending = 0;
  let codCollectedUnpaid = 0;
  let dwell1 = 0;
  let dwell2 = 0;
  let dwell3 = 0;

  const holidays = settings.holiday_dates;
  for (const s of shipments ?? []) {
    const norm = String(s.normalized_delivery_status ?? '');
    const cod = Number(s.collected_cod_amount ?? 0);
    const paid = Number(s.paid_cod_amount ?? 0);
    const updated = s.updated_at ? new Date(s.updated_at) : null;

    if (norm === 'delivered' && updated && updated >= new Date(bounds.start) && updated <= new Date(bounds.end)) {
      receivedToday += 1;
      codDeliveredToday += cod;
    }
    if (norm === 'in_transit' && updated && updated >= new Date(bounds.start) && updated <= new Date(bounds.end)) {
      sentToday += 1;
    }
    if (norm === 'in_office' && cod > 0) codPending += cod;
    if (cod > 0 && paid === 0 && ['in_office', 'in_transit', 'delivered'].includes(norm)) {
      codCollectedUnpaid += cod;
    }
    if (norm === 'in_office' && s.office_dwell_started_at) {
      const d = businessDwellDaysSince(String(s.office_dwell_started_at), now, holidays);
      if (d === 1) dwell1 += 1;
      else if (d === 2) dwell2 += 1;
      else if (d === 3) dwell3 += 1;
    }
  }

  const ctx: TemplateContext = {
    report_date: local.dateKey.split('-').reverse().join('.'),
    report_time: settings.daily_report_time,
    sent_today: String(sentToday),
    received_today: String(receivedToday),
    cod_delivered_today: formatMoneyEur(codDeliveredToday),
    cod_pending: formatMoneyEur(codPending),
    cod_collected_unpaid_today: formatMoneyEur(codCollectedUnpaid),
    dwell_day_1: String(dwell1),
    dwell_day_2: String(dwell2),
    dwell_day_3: String(dwell3),
  };

  const { body, version } = await renderReportTemplate(ctx);

  const phones = settings.admin_report_phones
    .map((p) => toE164(p))
    .filter(Boolean) as string[];

  for (const phone of phones) {
    const dedup = `report:${local.dateKey}:${phone}`;
    await enqueueSmsMessage({
      dedupKey: dedup,
      recipientCycleId: null,
      shipmentId: null,
      orderId: null,
      shipmentNumber: null,
      eventType: 'report',
      mode: settings.test_mode ? 'test' : 'production',
      phoneE164: phone,
      renderedBody: body,
      templateType: 'report',
      templateVersion: version,
      contextSnapshot: ctx,
    });
  }

  await supabaseAdmin.from('sms_daily_reports').insert({
    report_date: local.dateKey,
    report_type: 'admin_daily',
    recipient_phone: 'all',
    dedup_key: `${dedupBase}:all`,
    metrics: ctx,
    rendered_body: body,
  });

  return { sent: true };
}