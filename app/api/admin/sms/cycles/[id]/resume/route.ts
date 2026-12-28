export const runtime = 'nodejs';

import { NextRequest, NextResponse } from 'next/server';
import { withAdminAuth, structuredAdminErrorResponse } from '@/lib/admin-api-auth';
import { supabaseAdmin } from '@/lib/supabase/admin';

type Params = { params: Promise<{ id: string }> };

export async function POST(request: NextRequest, { params }: Params) {
  return withAdminAuth(request, async (_admin, requestId) => {
    const { id } = await params;
    try {
      const { error } = await supabaseAdmin
        .from('sms_recipient_cycles')
        .update({
          reminders_paused_until: null,
          pause_reason: null,
          updated_at: new Date().toISOString(),
        })
        .eq('id', id);
      if (error) throw error;
      return NextResponse.json({ success: true, requestId });
    } catch (err) {
      return structuredAdminErrorResponse({
        status: 500,
        code: 'RESUME_FAILED',
        title: 'Грешка',
        message: err instanceof Error ? err.message : 'Неуспешно възобновяване.',
        retryable: true,
        requestId,
      });
    }
  });
}