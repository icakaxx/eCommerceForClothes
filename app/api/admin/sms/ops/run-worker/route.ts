export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 60;

import { NextRequest, NextResponse } from 'next/server';
import { withAdminAuth, structuredAdminErrorResponse } from '@/lib/admin-api-auth';
import { runSmsWorker } from '@/lib/sms/worker';

export async function POST(request: NextRequest) {
  return withAdminAuth(request, async (_admin, requestId) => {
    try {
      const worker = await runSmsWorker();
      return NextResponse.json({
        success: true,
        ...worker,
        requestId,
      });
    } catch (err) {
      return structuredAdminErrorResponse({
        status: 500,
        code: 'SMS_OPS_WORKER_FAILED',
        title: 'SMS worker неуспешен',
        message: err instanceof Error ? err.message : 'Грешка.',
        retryable: true,
        requestId,
      });
    }
  });
}