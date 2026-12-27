export const runtime = 'nodejs';

import { NextRequest, NextResponse } from 'next/server';
import { withAdminAuth, structuredAdminErrorResponse } from '@/lib/admin-api-auth';
import { matchOrdersForForwardShipment } from '@/lib/econt/forward-service';

type Params = { params: Promise<{ id: string }> };

export async function GET(request: NextRequest, { params }: Params) {
  return withAdminAuth(request, async (_admin, requestId) => {
    const { id } = await params;
    try {
      const result = await matchOrdersForForwardShipment(id);
      return NextResponse.json({ success: true, ...result, requestId });
    } catch (err) {
      return structuredAdminErrorResponse({
        status: 500,
        code: 'MATCH_FAILED',
        title: 'Грешка при търсене',
        message: err instanceof Error ? err.message : 'Неуспешно съвпадение.',
        retryable: true,
        requestId,
      });
    }
  });
}