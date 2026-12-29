export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 60;

import { NextRequest, NextResponse } from 'next/server';
import { withAdminAuth, structuredAdminErrorResponse } from '@/lib/admin-api-auth';
import { runTrackingSync } from '@/lib/econt/sync-service';
import { getEcontRuntimeEnv } from '@/lib/econt/config';

/** Force-refresh recent labels (not only “due”) so 28.12 batches catch up faster. */
export async function POST(request: NextRequest) {
  return withAdminAuth(request, async (_admin, requestId) => {
    try {
      let limit = 30;
      try {
        const body = await request.json();
        if (typeof body?.limit === 'number') limit = Math.min(body.limit, 40);
      } catch {
        /* empty */
      }
      const result = await runTrackingSync({
        onlyDue: false,
        limit,
        runSmsEligibility: true,
      });
      return NextResponse.json({
        success: !result.alreadyRunning,
        alreadyRunning: result.alreadyRunning,
        environment: getEcontRuntimeEnv(),
        processed: result.processed,
        successCount: result.success,
        failureCount: result.failure,
        message: result.message,
        requestId,
      });
    } catch (err) {
      return structuredAdminErrorResponse({
        status: 500,
        code: 'SMS_OPS_SYNC_RECENT_FAILED',
        title: 'Econt sync неуспешен',
        message: err instanceof Error ? err.message : 'Грешка.',
        retryable: true,
        requestId,
      });
    }
  });
}