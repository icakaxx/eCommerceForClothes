export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 60;

import { NextRequest, NextResponse } from 'next/server';
import { withAdminAuth, structuredAdminErrorResponse } from '@/lib/admin-api-auth';
import { runTrackingSync } from '@/lib/econt/sync-service';
import { runSmsWorker } from '@/lib/sms/worker';
import { getEcontRuntimeEnv } from '@/lib/econt/config';

/** Admin trigger: same as cron econt-sync (batch 12) then sms-worker. No CRON_SECRET in browser. */
export async function POST(request: NextRequest) {
  return withAdminAuth(request, async (_admin, requestId) => {
    try {
      const tracking = await runTrackingSync({
        onlyDue: true,
        limit: 12,
        runSmsEligibility: true,
      });
      const worker = await runSmsWorker();
      return NextResponse.json({
        success: true,
        environment: getEcontRuntimeEnv(),
        tracking: {
          alreadyRunning: tracking.alreadyRunning,
          processed: tracking.processed,
          successCount: tracking.success,
          failureCount: tracking.failure,
          message: tracking.message,
        },
        worker: {
          pipelineActive: worker.pipelineActive,
          eligibilityScanned: worker.eligibilityScanned,
          claimed: worker.claimed,
          sent: worker.sent,
          failed: worker.failed,
          deferred: worker.deferred,
          skipped: worker.skipped,
        },
        requestId,
      });
    } catch (err) {
      return structuredAdminErrorResponse({
        status: 500,
        code: 'SMS_OPS_PIPELINE_FAILED',
        title: 'Неуспешно изпълнение',
        message: err instanceof Error ? err.message : 'Грешка при sync/worker.',
        retryable: true,
        requestId,
      });
    }
  });
}