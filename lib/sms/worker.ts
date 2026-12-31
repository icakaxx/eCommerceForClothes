import 'server-only';

import { supabaseAdmin } from '@/lib/supabase/admin';
import { claimDueMessages } from '@/lib/sms/outbox';
import { gatewayGetMessage, gatewaySendMessage } from '@/lib/sms/gateway';
import { getSmsSettings, countSmsSentTodayLocal } from '@/lib/sms/settings';
import { smsGatewayConfig } from '@/lib/sms/config';
import { sofiaLocalTime, isWithinSendWindow } from '@/lib/sms/business-calendar';
import { runSmsEligibilityScan } from '@/lib/sms/eligibility';
import { isAutomaticSmsPipelineActive, isSmsEnvKillSwitchOff } from '@/lib/sms/pipeline';
import {
  refreshShipmentsForMessages,
  validateMessageBeforeSend,
} from '@/lib/sms/pre-send-validate';
import { GATEWAY_QUEUE_RETRY_MS, isGatewayQueueFull } from '@/lib/sms/gateway-errors';

async function recordStatus(messageId: string, source: string, state: string, detail: Record<string, unknown>) {
  await supabaseAdmin.from('sms_status_history').insert({
    message_id: messageId,
    source,
    provider_state: state,
    detail,
  });
}

function mapProviderToStatus(state: string): string {
  const s = state.toLowerCase();
  if (s.includes('deliver')) return 'delivered';
  if (s.includes('sent')) return 'sent';
  if (s.includes('fail')) return 'failed';
  if (s.includes('process')) return 'submitted';
  return 'submitted';
}

async function deferMessage(id: string, reason: string, retryAt: string) {
  await supabaseAdmin
    .from('sms_messages')
    .update({
      status: 'queued',
      provider_error: reason,
      scheduled_at: retryAt,
      updated_at: new Date().toISOString(),
    })
    .eq('id', id);
}

export async function runSmsWorker(): Promise<{
  pipelineActive: boolean;
  eligibilityScanned: number;
  claimed: number;
  sent: number;
  failed: number;
  deferred: number;
  skipped: number;
}> {
  const settings = await getSmsSettings();
  const pipelineActive = isAutomaticSmsPipelineActive(settings);

  const canSend =
    pipelineActive && !isSmsEnvKillSwitchOff() && isWithinSendWindow(settings.send_window_start, settings.send_window_end);

  let eligibilityScanned = 0;
  let claimed: Awaited<ReturnType<typeof claimDueMessages>> = [];

  if (!canSend) {
    if (pipelineActive) {
      eligibilityScanned = await runSmsEligibilityScan(40);
    }
    return {
      pipelineActive,
      eligibilityScanned,
      claimed: 0,
      sent: 0,
      failed: 0,
      deferred: 0,
      skipped: 0,
    };
  }

  const { dateKey } = sofiaLocalTime();
  const sentToday = await countSmsSentTodayLocal(dateKey);
  if (sentToday >= settings.daily_sms_limit) {
    if (pipelineActive) {
      eligibilityScanned = await runSmsEligibilityScan(40);
    }
    return {
      pipelineActive,
      eligibilityScanned,
      claimed: 0,
      sent: 0,
      failed: 0,
      deferred: 0,
      skipped: 0,
    };
  }

  claimed = await claimDueMessages(6);
  const shipmentIds = [
    ...new Set(
      claimed
        .map((m) => (m.econt_shipment_id ? String(m.econt_shipment_id) : null))
        .filter(Boolean) as string[]
    ),
  ];

  const refresh = await refreshShipmentsForMessages(shipmentIds);
  if (!refresh.ok) {
    for (const msg of claimed) {
      await deferMessage(String(msg.id), refresh.error ?? 'econt_refresh_failed', new Date(Date.now() + 900_000).toISOString());
    }
    return {
      pipelineActive,
      eligibilityScanned,
      claimed: claimed.length,
      sent: 0,
      failed: 0,
      deferred: claimed.length,
      skipped: 0,
    };
  }

  let sent = 0;
  let failed = 0;
  let deferred = 0;
  let skipped = 0;
  const cfg = smsGatewayConfig();

  for (let claimIdx = 0; claimIdx < claimed.length; claimIdx++) {
    const msg = claimed[claimIdx];
    const id = String(msg.id);
    const mode = String(msg.mode ?? 'production');

    if (mode === 'production' && isSmsEnvKillSwitchOff()) {
      await deferMessage(id, 'SMS_ENABLED_false', new Date(Date.now() + 3600_000).toISOString());
      skipped += 1;
      continue;
    }

    const verdict = await validateMessageBeforeSend(msg);
    if (!verdict.ok) {
      if (['terminal_delivered', 'terminal_returned', 'milestone_no_longer_valid', 'duplicate_already_sent', 'cycle_inactive'].includes(verdict.reason)) {
        await supabaseAdmin
          .from('sms_messages')
          .update({
            status: 'cancelled',
            provider_error: verdict.reason,
            updated_at: new Date().toISOString(),
          })
          .eq('id', id);
        deferred += 1;
      } else {
        await deferMessage(id, verdict.reason, verdict.retryAt);
        deferred += 1;
      }
      continue;
    }

    const gatewayId = String(msg.gateway_message_id ?? id);
    const sendResult = await gatewaySendMessage({
      phoneE164: verdict.phoneE164,
      text: verdict.renderedBody,
      clientMessageId: gatewayId,
      ttlSeconds: 3600,
    });

    const now = new Date().toISOString();
    if (!sendResult.ok) {
      const queueFull = isGatewayQueueFull(sendResult.error);
      if (queueFull) {
        const retryAt = new Date(Date.now() + GATEWAY_QUEUE_RETRY_MS).toISOString();
        await deferMessage(id, 'gateway_queue_full', retryAt);
        deferred += 1;
        for (let j = claimIdx + 1; j < claimed.length; j++) {
          await deferMessage(
            String(claimed[j].id),
            'gateway_queue_full',
            new Date(Date.now() + GATEWAY_QUEUE_RETRY_MS).toISOString()
          );
          deferred += 1;
        }
        break;
      }
      await supabaseAdmin
        .from('sms_messages')
        .update({
          status: 'failed',
          provider_error: sendResult.error ?? 'send failed',
          rendered_body: verdict.renderedBody,
          phone_e164: verdict.phoneE164,
          submitted_at: now,
          updated_at: now,
        })
        .eq('id', id);
      await recordStatus(id, 'gateway', 'Failed', { error: sendResult.error });
      failed += 1;
      continue;
    }

    const status = mapProviderToStatus(sendResult.state ?? 'Pending');
    await supabaseAdmin
      .from('sms_messages')
      .update({
        status,
        provider_state: sendResult.state,
        gateway_message_id: sendResult.gatewayId,
        rendered_body: verdict.renderedBody,
        phone_e164: verdict.phoneE164,
        submitted_at: now,
        sent_at: status === 'sent' || status === 'delivered' ? now : null,
        updated_at: now,
      })
      .eq('id', id);
    await recordStatus(id, 'gateway', sendResult.state ?? 'Pending', {
      sim: cfg.simNumber,
    });
    sent += 1;
    await new Promise((r) => setTimeout(r, 2500));
  }

  if (!isSmsEnvKillSwitchOff()) {
    const { data: inFlight } = await supabaseAdmin
      .from('sms_messages')
      .select('id, gateway_message_id, status')
      .in('status', ['submitted', 'claimed'])
      .not('gateway_message_id', 'is', null)
      .limit(30);

    for (const row of inFlight ?? []) {
      const gid = String(row.gateway_message_id);
      const poll = await gatewayGetMessage(gid);
      if (!poll.ok || !poll.state) continue;
      const status = mapProviderToStatus(poll.state);
      const now = new Date().toISOString();
      await supabaseAdmin
        .from('sms_messages')
        .update({
          status,
          provider_state: poll.state,
          last_checked_at: now,
          delivered_at: status === 'delivered' ? now : null,
          updated_at: now,
        })
        .eq('id', row.id);
      await recordStatus(String(row.id), 'poll', poll.state, {});
    }
  }

  if (pipelineActive) {
    eligibilityScanned = await runSmsEligibilityScan(40);
  }

  return {
    pipelineActive,
    eligibilityScanned,
    claimed: claimed.length,
    sent,
    failed,
    deferred,
    skipped,
  };
}