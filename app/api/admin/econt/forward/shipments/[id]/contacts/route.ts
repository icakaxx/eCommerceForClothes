export const runtime = 'nodejs';

import { NextRequest, NextResponse } from 'next/server';
import { withAdminAuth, structuredAdminErrorResponse } from '@/lib/admin-api-auth';
import { addForwardContactLog } from '@/lib/econt/forward-service';

type Params = { params: Promise<{ id: string }> };

export async function POST(request: NextRequest, { params }: Params) {
  return withAdminAuth(request, async (admin, requestId) => {
    const { id } = await params;
    const body = await request.json().catch(() => ({}));
    try {
      const log = await addForwardContactLog({
        shipmentId: id,
        adminId: admin.id ?? admin.email ?? null,
        outcome: String(body.outcome ?? ''),
        note: body.note ?? null,
        callbackAt: body.callbackAt ?? null,
      });
      return NextResponse.json({ success: true, contact: log, requestId });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Грешка';
      if (message === 'INVALID_OUTCOME') {
        return structuredAdminErrorResponse({
          status: 400,
          code: 'INVALID_OUTCOME',
          title: 'Невалиден резултат',
          message: 'Изберете валиден резултат от обаждането.',
          retryable: false,
          requestId,
        });
      }
      return structuredAdminErrorResponse({
        status: 500,
        code: 'CONTACT_LOG_FAILED',
        title: 'Неуспешен запис',
        message,
        retryable: true,
        requestId,
      });
    }
  });
}