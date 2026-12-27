export const runtime = 'nodejs';

import { NextRequest, NextResponse } from 'next/server';
import { withAdminAuth, structuredAdminErrorResponse } from '@/lib/admin-api-auth';
import { listForwardQueue } from '@/lib/econt/forward-service';
import { forwardModuleEnabled } from '@/lib/econt/forward-config';

export async function GET(request: NextRequest) {
  return withAdminAuth(request, async (_admin, requestId) => {
    if (!forwardModuleEnabled()) {
      return structuredAdminErrorResponse({
        status: 503,
        code: 'FORWARD_DISABLED',
        title: 'Модулът е изключен',
        message: 'Препрати пратки е изключен чрез ECONT_FORWARD_ENABLED=false.',
        retryable: false,
        requestId,
      });
    }

    try {
      const sp = request.nextUrl.searchParams;
      const view = (sp.get('view') ?? 'eligible') as 'eligible' | 'pipeline' | 'all';
      const data = await listForwardQueue({
        page: Number(sp.get('page') ?? 1),
        pageSize: Number(sp.get('pageSize') ?? 20),
        view,
        internalStatus: sp.get('internalStatus') ?? undefined,
        search: sp.get('search') ?? undefined,
      });
      return NextResponse.json({ success: true, ...data, requestId });
    } catch (err) {
      return structuredAdminErrorResponse({
        status: 500,
        code: 'FORWARD_QUEUE_FAILED',
        title: 'Грешка при зареждане',
        message: err instanceof Error ? err.message : 'Неуспешно зареждане на опашката.',
        retryable: true,
        requestId,
      });
    }
  });
}