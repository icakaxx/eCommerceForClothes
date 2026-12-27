export const runtime = 'nodejs';

import { NextRequest, NextResponse } from 'next/server';
import { withAdminAuth, structuredAdminErrorResponse } from '@/lib/admin-api-auth';
import { getForwardShipmentDetail } from '@/lib/econt/forward-service';

type Params = { params: Promise<{ id: string }> };

export async function GET(request: NextRequest, { params }: Params) {
  return withAdminAuth(request, async (_admin, requestId) => {
    const { id } = await params;
    try {
      const detail = await getForwardShipmentDetail(id);
      if (!detail) {
        return structuredAdminErrorResponse({
          status: 404,
          code: 'NOT_FOUND',
          title: 'Пратката не е намерена',
          message: 'Няма запис за тази пратка.',
          retryable: false,
          requestId,
        });
      }
      return NextResponse.json({ success: true, ...detail, requestId });
    } catch (err) {
      return structuredAdminErrorResponse({
        status: 500,
        code: 'FORWARD_DETAIL_FAILED',
        title: 'Грешка',
        message: err instanceof Error ? err.message : 'Неуспешно зареждане.',
        retryable: true,
        requestId,
      });
    }
  });
}