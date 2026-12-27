export const runtime = 'nodejs';

import { NextRequest, NextResponse } from 'next/server';
import { withAdminAuth, structuredAdminErrorResponse } from '@/lib/admin-api-auth';
import { patchForwardInternalStatus } from '@/lib/econt/forward-service';

type Params = { params: Promise<{ id: string }> };

export async function PATCH(request: NextRequest, { params }: Params) {
  return withAdminAuth(request, async (_admin, requestId) => {
    const { id } = await params;
    const body = await request.json().catch(() => ({}));
    const status = String(body.status ?? body.internalForwardStatus ?? '').trim();
    if (!status) {
      return structuredAdminErrorResponse({
        status: 400,
        code: 'MISSING_STATUS',
        title: 'Липсва статус',
        message: 'Подайте поле status.',
        retryable: false,
        requestId,
      });
    }
    try {
      const row = await patchForwardInternalStatus(id, status);
      return NextResponse.json({ success: true, shipment: row, requestId });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Грешка';
      return structuredAdminErrorResponse({
        status: message === 'INVALID_STATUS' ? 400 : 500,
        code: message === 'INVALID_STATUS' ? 'INVALID_STATUS' : 'PATCH_FAILED',
        title: 'Неуспешна промяна',
        message: message === 'INVALID_STATUS' ? 'Невалиден вътрешен статус.' : message,
        retryable: message !== 'INVALID_STATUS',
        requestId,
      });
    }
  });
}