export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

import { NextRequest, NextResponse } from 'next/server';
import { withAdminAuth } from '@/lib/admin-api-auth';
import { listLiveRecordings } from '@/lib/live/recordings';
import { logger } from '@/lib/logger';

export async function GET(request: NextRequest) {
  return withAdminAuth(request, async () => {
    try {
      const streamPath =
        new URL(request.url).searchParams.get('streamPath') || 'modabox-live';
      const result = await listLiveRecordings(streamPath);

      return NextResponse.json({
        success: true,
        recordings: result.recordings,
        source: result.source,
        warning: result.error || null,
      });
    } catch (error) {
      logger.error('GET /api/admin/live/recordings error', error);
      return NextResponse.json(
        { success: false, error: 'Failed to load recordings' },
        { status: 500 }
      );
    }
  });
}
