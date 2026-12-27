export const runtime = 'nodejs';

import { NextRequest, NextResponse } from 'next/server';
import { withAdminAuth, structuredAdminErrorResponse } from '@/lib/admin-api-auth';
import { getForwardStats } from '@/lib/econt/forward-service';
import { forwardModuleEnabled } from '@/lib/econt/forward-config';

export async function GET(request: NextRequest) {
  return withAdminAuth(request, async (_admin, requestId) => {
    if (!forwardModuleEnabled()) {
      return NextResponse.json({
        success: true,
        eligible: 0,
        pipelineTotal: 0,
        byInternalStatus: {},
        disabled: true,
        requestId,
      });
    }
    try {
      const stats = await getForwardStats();
      return NextResponse.json({ success: true, ...stats, requestId });
    } catch (err) {
      return structuredAdminErrorResponse({
        status: 500,
        code: 'FORWARD_STATS_FAILED',
        title: 'Грешка при статистика',
        message: err instanceof Error ? err.message : 'Неуспешно зареждане.',
        retryable: true,
        requestId,
      });
    }
  });
}