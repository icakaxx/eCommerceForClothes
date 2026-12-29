export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

import { NextRequest, NextResponse } from 'next/server';
import { withAdminAuth, structuredAdminErrorResponse } from '@/lib/admin-api-auth';
import { getSmsSettings } from '@/lib/sms/settings';
import {
  isSmsGatewayConfigured,
  isSmsSendAllowed,
  smsGatewayConfig,
  smsGatewayMissingEnv,
} from '@/lib/sms/config';
import { isAutomaticSmsPipelineActive, isSmsEnvKillSwitchOff } from '@/lib/sms/pipeline';

export async function GET(request: NextRequest) {
  return withAdminAuth(request, async (_admin, requestId) => {
    try {
      const settings = await getSmsSettings();
      const cfg = smsGatewayConfig();
      return NextResponse.json({
        success: true,
        pipeline: {
          envKillSwitchOff: isSmsEnvKillSwitchOff(),
          smsEnabledEnv: cfg.enabled,
          automaticActive: isAutomaticSmsPipelineActive(settings),
          sendAllowed: isSmsSendAllowed(),
        },
        settings: {
          master_enabled: settings.master_enabled,
          test_mode: settings.test_mode,
          activation_watermark: settings.activation_watermark,
          send_window_start: settings.send_window_start,
          send_window_end: settings.send_window_end,
        },
        gateway: {
          configured: isSmsGatewayConfigured(),
          missingEnv: smsGatewayMissingEnv(),
        },
        requestId,
      });
    } catch (err) {
      return structuredAdminErrorResponse({
        status: 500,
        code: 'SMS_OPS_STATUS_FAILED',
        title: 'Грешка',
        message: err instanceof Error ? err.message : 'Неуспешна проверка.',
        retryable: true,
        requestId,
      });
    }
  });
}