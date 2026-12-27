export const runtime = 'nodejs';

import { NextRequest, NextResponse } from 'next/server';
import { withAdminAuth, structuredAdminErrorResponse } from '@/lib/admin-api-auth';
import { runForwardSync } from '@/lib/econt/forward-service';
import { forwardModuleEnabled } from '@/lib/econt/forward-config';

export async function POST(request: NextRequest) {
  return withAdminAuth(request, async (_admin, requestId) => {
    if (!forwardModuleEnabled()) {
      return structuredAdminErrorResponse({
        status: 503,
        code: 'FORWARD_DISABLED',
        title: 'Модулът е изключен',
        message: 'Синхронизацията за препращане е изключена.',
        retryable: false,
        requestId,
      });
    }

    try {
      let shipmentIds: string[] | undefined;
      const body = await request.json().catch(() => ({}));
      if (Array.isArray(body?.shipmentIds)) {
        shipmentIds = body.shipmentIds.map(String).filter(Boolean);
      }
      const result = await runForwardSync(shipmentIds);
      return NextResponse.json({ ...result, success: true, requestId });
    } catch (err) {
      return structuredAdminErrorResponse({
        status: 500,
        code: 'FORWARD_SYNC_FAILED',
        title: 'Грешка при синхронизация',
        message: err instanceof Error ? err.message : 'Sync неуспешен.',
        retryable: true,
        requestId,
      });
    }
  });
}