export const runtime = 'nodejs';

import { NextRequest, NextResponse } from 'next/server';
import { withAdminAuth, structuredAdminErrorResponse } from '@/lib/admin-api-auth';
import { supabaseAdmin } from '@/lib/supabase/admin';
import { getSmsSettings } from '@/lib/sms/settings';
import {
  isSmsGatewayConfigured,
  isSmsSendAllowed,
  smsGatewayConfig,
  smsGatewayMissingEnv,
} from '@/lib/sms/config';
import { gatewayListDevices } from '@/lib/sms/gateway';
import { isAutomaticSmsPipelineActive, isSmsEnvKillSwitchOff } from '@/lib/sms/pipeline';

export async function GET(request: NextRequest) {
  return withAdminAuth(request, async (_admin, requestId) => {
    try {
      const settings = await getSmsSettings();
      const cfg = smsGatewayConfig();
      const today = new Date().toISOString().slice(0, 10);

      const { count: queued } = await supabaseAdmin
        .from('sms_messages')
        .select('id', { count: 'exact', head: true })
        .eq('status', 'queued');

      const { count: failed } = await supabaseAdmin
        .from('sms_messages')
        .select('id', { count: 'exact', head: true })
        .eq('status', 'failed')
        .gte('created_at', `${today}T00:00:00Z`);

      const { count: sentToday } = await supabaseAdmin
        .from('sms_messages')
        .select('id', { count: 'exact', head: true })
        .in('status', ['sent', 'delivered', 'submitted'])
        .gte('created_at', `${today}T00:00:00Z`);

      const deviceProbe = await gatewayListDevices();

      return NextResponse.json({
        success: true,
        settings,
        pipeline: {
          envKillSwitchOff: isSmsEnvKillSwitchOff(),
          automaticActive: isAutomaticSmsPipelineActive(settings),
          sendAllowed: isSmsSendAllowed(),
        },
        gateway: {
          configured: isSmsGatewayConfigured(),
          missingEnv: smsGatewayMissingEnv(),
          envEnabled: cfg.enabled,
          testSendReady: isSmsGatewayConfigured(),
          simNumber: cfg.simNumber,
          baseUrl: cfg.baseUrl,
          deviceProbe: deviceProbe.ok
            ? {
                ok: true,
                configuredDeviceFound: deviceProbe.configuredDeviceFound,
                deviceCount: deviceProbe.deviceCount,
              }
            : { ok: false, error: deviceProbe.error },
        },
        stats: {
          queued: queued ?? 0,
          failedToday: failed ?? 0,
          attemptedToday: sentToday ?? 0,
        },
        requestId,
      });
    } catch (err) {
      return structuredAdminErrorResponse({
        status: 500,
        code: 'SMS_DASHBOARD_FAILED',
        title: 'Грешка',
        message: err instanceof Error ? err.message : 'Неуспешно зареждане.',
        retryable: true,
        requestId,
      });
    }
  });
}