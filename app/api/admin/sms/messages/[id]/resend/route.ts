export const runtime = 'nodejs';

import { NextRequest, NextResponse } from 'next/server';
import { withAdminAuth, structuredAdminErrorResponse } from '@/lib/admin-api-auth';
import { resendSmsMessageById } from '@/lib/sms/resend';

type Params = { params: Promise<{ id: string }> };

export async function POST(request: NextRequest, { params }: Params) {
  return withAdminAuth(request, async (_admin, requestId) => {
    const { id } = await params;
    try {
      const result = await resendSmsMessageById(id);
      if (!result.ok) {
        return structuredAdminErrorResponse({
          status: 400,
          code: 'SMS_RESEND_FAILED',
          title: 'Неуспешно преизпращане',
          message: result.error ?? 'Неуспешно.',
          retryable: false,
          requestId,
        });
      }
      return NextResponse.json({
        success: true,
        newMessageId: result.newMessageId,
        renderedPreview: result.renderedPreview,
        requestId,
      });
    } catch (err) {
      return structuredAdminErrorResponse({
        status: 500,
        code: 'SMS_RESEND_ERROR',
        title: 'Грешка',
        message: err instanceof Error ? err.message : 'Неуспешно преизпращане.',
        retryable: true,
        requestId,
      });
    }
  });
}