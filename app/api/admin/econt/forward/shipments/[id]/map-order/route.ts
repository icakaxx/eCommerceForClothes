export const runtime = 'nodejs';

import { NextRequest, NextResponse } from 'next/server';
import { withAdminAuth, structuredAdminErrorResponse } from '@/lib/admin-api-auth';
import { mapForwardManualOrder } from '@/lib/econt/forward-service';

type Params = { params: Promise<{ id: string }> };

export async function POST(request: NextRequest, { params }: Params) {
  return withAdminAuth(request, async (_admin, requestId) => {
    const { id } = await params;
    const body = await request.json().catch(() => ({}));
    const orderId = String(body.orderId ?? '').trim();
    if (!orderId) {
      return structuredAdminErrorResponse({
        status: 400,
        code: 'MISSING_ORDER',
        title: 'Липсва поръчка',
        message: 'Подайте orderId.',
        retryable: false,
        requestId,
      });
    }
    try {
      const row = await mapForwardManualOrder(id, orderId);
      const { rotateRecipientCycle } = await import('@/lib/sms/recipient-cycle');
      await rotateRecipientCycle(id, 'forward_manual_order_mapped');
      return NextResponse.json({ success: true, shipment: row, requestId });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Грешка';
      return structuredAdminErrorResponse({
        status: message === 'ORDER_NOT_FOUND' ? 404 : 500,
        code: message === 'ORDER_NOT_FOUND' ? 'ORDER_NOT_FOUND' : 'MAP_FAILED',
        title: 'Неуспешно мапване',
        message: message === 'ORDER_NOT_FOUND' ? 'Поръчката не съществува.' : message,
        retryable: message !== 'ORDER_NOT_FOUND',
        requestId,
      });
    }
  });
}