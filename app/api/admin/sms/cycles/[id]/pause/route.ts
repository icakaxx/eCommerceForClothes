export const runtime = 'nodejs';

import { NextRequest, NextResponse } from 'next/server';
import { withAdminAuth, structuredAdminErrorResponse } from '@/lib/admin-api-auth';
import { pauseCycleReminders } from '@/lib/sms/recipient-cycle';

type Params = { params: Promise<{ id: string }> };

export async function POST(request: NextRequest, { params }: Params) {
  return withAdminAuth(request, async (_admin, requestId) => {
    const { id } = await params;
    try {
      const body = (await request.json()) as { until?: string; days?: number; reason?: string };
      let untilIso = body.until?.trim();
      if (!untilIso && typeof body.days === 'number' && body.days > 0) {
        const d = new Date();
        d.setDate(d.getDate() + body.days);
        untilIso = d.toISOString();
      }
      if (!untilIso) {
        return structuredAdminErrorResponse({
          status: 400,
          code: 'INVALID_UNTIL',
          title: 'Невалидна пауза',
          message: 'Подайте until (ISO) или days.',
          retryable: false,
          requestId,
        });
      }
      await pauseCycleReminders(id, untilIso, body.reason?.trim() || 'admin_pause');
      return NextResponse.json({ success: true, until: untilIso, requestId });
    } catch (err) {
      return structuredAdminErrorResponse({
        status: 500,
        code: 'PAUSE_FAILED',
        title: 'Грешка',
        message: err instanceof Error ? err.message : 'Неуспешна пауза.',
        retryable: true,
        requestId,
      });
    }
  });
}