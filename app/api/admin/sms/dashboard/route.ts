export const runtime = 'nodejs';

import { NextRequest, NextResponse } from 'next/server';
import { withAdminAuth, structuredAdminErrorResponse } from '@/lib/admin-api-auth';
import { supabaseAdmin } from '@/lib/supabase/admin';
import { getSmsSettings } from '@/lib/sms/settings';
import { isSmsSendAllowed, smsGatewayConfig } from '@/lib/sms/config';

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

      return NextResponse.json({
        success: true,
        settings,
        gateway: {
          configured: Boolean(cfg.username && cfg.password && cfg.deviceId),
          envEnabled: cfg.enabled,
          sendAllowed: isSmsSendAllowed(),
          simNumber: cfg.simNumber,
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