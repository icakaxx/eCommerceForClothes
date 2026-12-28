export const runtime = 'nodejs';

import { NextRequest, NextResponse } from 'next/server';
import { withAdminAuth, structuredAdminErrorResponse } from '@/lib/admin-api-auth';
import { supabaseAdmin } from '@/lib/supabase/admin';
import { ensureSmsTemplatesSeeded } from '@/lib/sms/settings';
import { sanitizeTemplateBody } from '@/lib/sms/template-render';

export async function GET(request: NextRequest) {
  return withAdminAuth(request, async (_admin, requestId) => {
    await ensureSmsTemplatesSeeded();
    const { data } = await supabaseAdmin.from('sms_templates').select('*').order('template_type');
    return NextResponse.json({ success: true, items: data ?? [], requestId });
  });
}

export async function PATCH(request: NextRequest) {
  return withAdminAuth(request, async (_admin, requestId) => {
    try {
      const body = await request.json();
      const templateType = String(body.templateType ?? '').trim();
      if (!templateType) {
        return structuredAdminErrorResponse({
          status: 400,
          code: 'MISSING_TYPE',
          title: 'Липсва тип',
          message: 'Подайте templateType.',
          retryable: false,
          requestId,
        });
      }
      const updates: Record<string, unknown> = { updated_at: new Date().toISOString() };
      if (typeof body.body === 'string') {
        updates.body = sanitizeTemplateBody(body.body);
        const { data: current } = await supabaseAdmin
          .from('sms_templates')
          .select('version')
          .eq('template_type', templateType)
          .maybeSingle();
        updates.version = (current?.version ?? 1) + 1;
      }
      if (typeof body.enabled === 'boolean') updates.enabled = body.enabled;

      const { data, error } = await supabaseAdmin
        .from('sms_templates')
        .update(updates)
        .eq('template_type', templateType)
        .select('*')
        .single();
      if (error) throw error;
      return NextResponse.json({ success: true, template: data, requestId });
    } catch (err) {
      return structuredAdminErrorResponse({
        status: 500,
        code: 'SMS_TEMPLATE_FAILED',
        title: 'Грешка',
        message: err instanceof Error ? err.message : 'Неуспешен запис.',
        retryable: true,
        requestId,
      });
    }
  });
}