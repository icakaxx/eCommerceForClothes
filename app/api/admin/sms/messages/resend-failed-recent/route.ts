export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 60;

import { NextRequest, NextResponse } from 'next/server';
import { withAdminAuth, structuredAdminErrorResponse } from '@/lib/admin-api-auth';
import { listFailedMessagesInWindow, resendFailedMessagesInWindow } from '@/lib/sms/resend';

export async function GET(request: NextRequest) {
  return withAdminAuth(request, async (_admin, requestId) => {
    try {
      const hours = Number(request.nextUrl.searchParams.get('hours') ?? '24');
      const preview = await listFailedMessagesInWindow({ hours: Number.isFinite(hours) ? hours : 24 });
      return NextResponse.json({ success: true, ...preview, requestId });
    } catch (err) {
      return structuredAdminErrorResponse({
        status: 500,
        code: 'SMS_RESEND_FAILED_LIST',
        title: 'Грешка',
        message: err instanceof Error ? err.message : 'Неуспешен преглед.',
        retryable: true,
        requestId,
      });
    }
  });
}

export async function POST(request: NextRequest) {
  return withAdminAuth(request, async (_admin, requestId) => {
    try {
      let hours = 24;
      let processAll = true;
      try {
        const body = await request.json();
        if (typeof body?.hours === 'number') hours = body.hours;
        if (body?.processAll === false) processAll = false;
      } catch {
        /* empty */
      }
      const result = await resendFailedMessagesInWindow({ hours, processAll });
      return NextResponse.json({ success: true, ...result, requestId });
    } catch (err) {
      return structuredAdminErrorResponse({
        status: 500,
        code: 'SMS_RESEND_FAILED_BATCH',
        title: 'Грешка',
        message: err instanceof Error ? err.message : 'Неуспешно преизпращане.',
        retryable: true,
        requestId,
      });
    }
  });
}