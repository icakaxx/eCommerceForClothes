export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 60;

import { NextRequest, NextResponse } from 'next/server';
import { withAdminAuth, structuredAdminErrorResponse } from '@/lib/admin-api-auth';
import { runTrackingSync } from '@/lib/econt/sync-service';
import { getEcontRuntimeEnv } from '@/lib/econt/config';

/** Legacy alias — prefer POST /sync-tracking with { batchUpdate: true }. */
export async function POST(request: NextRequest) {
  return withAdminAuth(request, async (_admin, requestId) => {
    try {
      const result = await runTrackingSync({
        onlyDue: false,
        limit: 24,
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