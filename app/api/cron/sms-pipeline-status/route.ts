export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

import { timingSafeEqual } from 'crypto';
import { NextRequest, NextResponse } from 'next/server';
import { getSmsSettings } from '@/lib/sms/settings';
import {
  isSmsGatewayConfigured,
  isSmsSendAllowed,
  smsGatewayConfig,
  smsGatewayMissingEnv,
} from '@/lib/sms/config';
import { isAutomaticSmsPipelineActive, isSmsEnvKillSwitchOff } from '@/lib/sms/pipeline';

function authorized(request: NextRequest): boolean {
  const expected = process.env.CRON_SECRET?.trim();
  if (!expected) return false;
  const header = request.headers.get('authorization') ?? '';
  const token = header.startsWith('Bearer ') ? header.slice(7) : '';
  const a = Buffer.from(token);
  const b = Buffer.from(expected);
  if (a.length !== b.length || a.length === 0) return false;
  return timingSafeEqual(a, b);
}

/** Read-only pipeline flags for ops (no shipment scan). Auth: CRON_SECRET. */
export async function GET(request: NextRequest) {
  if (!authorized(request)) {
    return NextResponse.json({ success: false, error: { code: 'UNAUTHORIZED' } }, { status: 401 });
  }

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
    },
    gateway: {
      configured: isSmsGatewayConfigured(),
      missingEnv: smsGatewayMissingEnv(),
    },
  });
}