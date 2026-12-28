export const runtime = 'nodejs';

import { NextRequest, NextResponse } from 'next/server';
import { withAdminAuth, structuredAdminErrorResponse } from '@/lib/admin-api-auth';
import { supabaseAdmin } from '@/lib/supabase/admin';
import { getSmsSettings } from '@/lib/sms/settings';

export async function GET(request: NextRequest) {
  return withAdminAuth(request, async (_admin, requestId) => {
    const settings = await getSmsSettings();
    return NextResponse.json({ success: true, settings, requestId });
  });
}

export async function PATCH(request: NextRequest) {
  return withAdminAuth(request, async (_admin, requestId) => {
    try {
      const body = await request.json();
      const patch: Record<string, unknown> = { updated_at: new Date().toISOString() };
      const allowed = [
        'master_enabled',
        'test_mode',
        'test_send_enabled',
        'template_accepted_enabled',
        'template_arrived_enabled',
        'template_dwell_1_enabled',
        'template_dwell_2_enabled',
        'template_dwell_3_enabled',
        'daily_report_enabled',
        'send_window_start',
        'send_window_end',
        'daily_sms_limit',
        'activation_watermark',
        'daily_report_time',
        'reminder_time',
        'holiday_dates',
        'admin_report_phones',
      ];
      for (const key of allowed) {
        if (key in body) patch[key] = body[key];
      }
      if (body.setActivationWatermarkNow === true) {
        patch.activation_watermark = new Date().toISOString();
      }

      const { data, error } = await supabaseAdmin
        .from('sms_settings')
        .update(patch)
        .eq('id', 1)
        .select('*')
        .single();
      if (error) throw error;

      return NextResponse.json({ success: true, settings: data, requestId });
    } catch (err) {
      return structuredAdminErrorResponse({
        status: 500,
        code: 'SMS_SETTINGS_FAILED',
        title: 'Грешка',
        message: err instanceof Error ? err.message : 'Неуспешен запис.',
        retryable: true,
        requestId,
      });
    }
  });
}