export const runtime = 'nodejs';

import { NextRequest, NextResponse } from 'next/server';
import { withAdminAuth, structuredAdminErrorResponse } from '@/lib/admin-api-auth';
import { supabaseAdmin } from '@/lib/supabase/admin';

type Params = { params: Promise<{ id: string }> };

export async function GET(request: NextRequest, { params }: Params) {
  return withAdminAuth(request, async (_admin, requestId) => {
    const { id } = await params;
    try {
      const { data: message } = await supabaseAdmin
        .from('sms_messages')
        .select('*')
        .eq('id', id)
        .maybeSingle();
      if (!message) {
        return structuredAdminErrorResponse({
          status: 404,
          code: 'NOT_FOUND',
          title: 'Не е намерено',
          message: 'Съобщението не съществува.',
          retryable: false,
          requestId,
        });
      }
      const { data: history } = await supabaseAdmin
        .from('sms_status_history')
        .select('*')
        .eq('message_id', id)
        .order('observed_at', { ascending: false });
      return NextResponse.json({ success: true, message, history: history ?? [], requestId });
    } catch (err) {
      return structuredAdminErrorResponse({
        status: 500,
        code: 'SMS_MESSAGE_FAILED',
        title: 'Грешка',
        message: err instanceof Error ? err.message : 'Неуспешно зареждане.',
        retryable: true,
        requestId,
      });
    }
  });
}