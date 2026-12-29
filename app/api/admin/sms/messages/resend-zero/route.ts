export const runtime = 'nodejs';

import { NextRequest, NextResponse } from 'next/server';
import { withAdminAuth, structuredAdminErrorResponse } from '@/lib/admin-api-auth';
import { resendZeroAmountMessages } from '@/lib/sms/resend';

export async function POST(request: NextRequest) {
  return withAdminAuth(request, async (_admin, requestId) => {
    try {
      let limit = 50;
      try {
        const body = await request.json();
        if (typeof body?.limit === 'number') limit = body.limit;
      } catch {
        /* empty body ok */
      }
      const result = await resendZeroAmountMessages({ limit });
      return NextResponse.json({ success: true, ...result, requestId });
    } catch (err) {
      return structuredAdminErrorResponse({
        status: 500,
        code: 'SMS_RESEND_BULK_ERROR',
        title: 'Грешка',
        message: err instanceof Error ? err.message : 'Неуспешно групово преизпращане.',
        retryable: true,
        requestId,
      });
    }
  });
}