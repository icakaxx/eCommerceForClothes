export const runtime = 'nodejs';

import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { withAdminAuth } from '@/lib/admin-api-auth';
import { dispatchLiveNotificationCampaign } from '@/lib/live/notifications-service';
import { logger } from '@/lib/logger';

const sendSchema = z.object({
  sessionId: z.string().uuid().optional().nullable(),
  type: z.enum(['upcoming', 'live_started']),
  title: z.string().trim().min(3).max(120),
  body: z.string().trim().min(3).max(300),
});

export async function POST(request: NextRequest) {
  return withAdminAuth(request, async () => {
    try {
      const raw = await request.json().catch(() => null);
      const parsed = sendSchema.safeParse(raw);
      if (!parsed.success) {
        return NextResponse.json(
          { success: false, error: parsed.error.issues[0]?.message || 'Invalid campaign payload' },
          { status: 400 }
        );
      }

      const result = await dispatchLiveNotificationCampaign({
        sessionId: parsed.data.sessionId,
        type: parsed.data.type,
        title: parsed.data.title,
        body: parsed.data.body,
      });

      return NextResponse.json({ success: true, result });
    } catch (error) {
      logger.error('POST /api/admin/live/notifications/send error', error);
      return NextResponse.json(
        { success: false, error: 'Failed to dispatch notifications' },
        { status: 500 }
      );
    }
  });
}
