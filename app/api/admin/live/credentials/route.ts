export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

import { NextRequest, NextResponse } from 'next/server';
import { withAdminAuth } from '@/lib/admin-api-auth';
import {
  getOrCreateStreamCredential,
  rotateStreamCredential,
} from '@/lib/live/stream-credentials';
import { logger } from '@/lib/logger';

export async function GET(request: NextRequest) {
  return withAdminAuth(request, async (admin) => {
    try {
      const streamPath =
        new URL(request.url).searchParams.get('streamPath') || 'modabox-live';
      const ingest = await getOrCreateStreamCredential(streamPath, admin.id);
      return NextResponse.json({ success: true, ingest });
    } catch (error) {
      logger.error('GET /api/admin/live/credentials error', error);
      return NextResponse.json(
        { success: false, error: 'Failed to load stream credentials' },
        { status: 500 }
      );
    }
  });
}

export async function POST(request: NextRequest) {
  return withAdminAuth(request, async (admin) => {
    try {
      const body = (await request.json().catch(() => ({}))) as { streamPath?: string };
      const ingest = await rotateStreamCredential(
        body.streamPath || 'modabox-live',
        admin.id
      );
      return NextResponse.json({ success: true, ingest });
    } catch (error) {
      logger.error('POST /api/admin/live/credentials error', error);
      return NextResponse.json(
        { success: false, error: 'Failed to rotate stream credentials' },
        { status: 500 }
      );
    }
  });
}
