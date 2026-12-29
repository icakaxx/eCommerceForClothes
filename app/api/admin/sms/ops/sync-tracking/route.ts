export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 60;

import { NextRequest, NextResponse } from 'next/server';
import { withAdminAuth, structuredAdminErrorResponse } from '@/lib/admin-api-auth';
import { runTrackingSync } from '@/lib/econt/sync-service';
import { getEcontRuntimeEnv } from '@/lib/econt/config';

export async function POST(request: NextRequest) {
  return withAdminAuth(request, async (_admin, requestId) => {
    try {
      let batchUpdate = false;
      let limit = 24;
      let forceUnlock = false;
      try {
        const body = await request.json();
        if (body?.batchUpdate === true || body?.mode === 'batch') batchUpdate = true;
        if (body?.forceUnlock === true) forceUnlock = true;
        if (typeof body?.limit === 'number') {
          limit = Math.min(Math.max(1, body.limit), batchUpdate ? 30 : 24);
        }
      } catch {
        /* empty body — default due sync */
      }

      const result = await runTrackingSync({
        onlyDue: !batchUpdate,
        limit: batchUpdate ? Math.min(limit, 24) : limit,
        runSmsEligibility: batchUpdate ? false : true,
        forceUnlock,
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
        code: 'SMS_OPS_SYNC_FAILED',
        title: 'Econt sync неуспешен',
        message: err instanceof Error ? err.message : 'Грешка.',
        retryable: true,
        requestId,
      });
    }
  });
}