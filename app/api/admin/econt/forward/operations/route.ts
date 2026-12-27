export const runtime = 'nodejs';

import { NextRequest, NextResponse } from 'next/server';
import { withAdminAuth, structuredAdminErrorResponse } from '@/lib/admin-api-auth';
import { createForwardOperationDraft } from '@/lib/econt/forward-service';

export async function POST(request: NextRequest) {
  return withAdminAuth(request, async (admin, requestId) => {
    const body = await request.json().catch(() => ({}));
    const sourceShipmentId = String(body.sourceShipmentId ?? '').trim();
    if (!sourceShipmentId) {
      return structuredAdminErrorResponse({
        status: 400,
        code: 'MISSING_SHIPMENT',
        title: 'Липсва пратка',
        message: 'Подайте sourceShipmentId.',
        retryable: false,
        requestId,
      });
    }
    try {
      const operation = await createForwardOperationDraft({
        sourceShipmentId,
        targetOrderId: body.targetOrderId ? String(body.targetOrderId) : null,
        mode: body.mode === 'existing_order' ? 'existing_order' : 'new_customer',
        adminId: admin.id ?? admin.email ?? null,
      });
      return NextResponse.json({ success: true, operation, requestId });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Грешка';
      const code =
        message === 'SHIPMENT_NOT_FOUND'
          ? 'NOT_FOUND'
          : message === 'FORWARD_IN_PROGRESS'
            ? 'CONFLICT'
            : 'DRAFT_FAILED';
      return structuredAdminErrorResponse({
        status: code === 'NOT_FOUND' ? 404 : code === 'CONFLICT' ? 409 : 500,
        code,
        title: code === 'CONFLICT' ? 'Вече се обработва' : 'Черновата не е създадена',
        message:
          code === 'CONFLICT'
            ? 'За тази пратка вече има активна операция за препращане.'
            : message,
        retryable: code !== 'CONFLICT' && code !== 'NOT_FOUND',
        requestId,
      });
    }
  });
}