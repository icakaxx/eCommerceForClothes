export const runtime = 'nodejs';

import { NextRequest, NextResponse } from 'next/server';
import { supabaseAdmin } from '@/lib/supabase/admin';
import { getClientIp } from '@/lib/rateLimit';
import { checkLiveRateLimit } from '@/lib/live/rate-limit';
import { liveAnalyticsEventSchema } from '@/lib/live/chat-validation';
import { logger } from '@/lib/logger';

/**
 * Records high-value live shopping funnel events (join, leave, product_click,
 * add_to_cart, checkout_start) and updates peak/total viewer counters on live_sessions.
 * Never called per-second (live presence handles concurrent viewer count).
 */
export async function POST(request: NextRequest) {
  try {
    const ip = getClientIp(request);
    const rate = await checkLiveRateLimit('analytics', ip);
    if (!rate.allowed) {
      return NextResponse.json({ success: false, error: 'Rate limit exceeded' }, { status: 429 });
    }

    const rawBody = await request.json().catch(() => null);
    const parsed = liveAnalyticsEventSchema.safeParse(rawBody);
    if (!parsed.success) {
      return NextResponse.json({ success: false, error: 'Invalid event payload' }, { status: 400 });
    }

    const {
      sessionId,
      viewerId,
      eventType,
      productId,
      durationSeconds,
      concurrentViewers,
      utmSource,
      utmMedium,
      utmCampaign,
    } = parsed.data;

    const { data: session } = await supabaseAdmin
      .from('live_sessions')
      .select('id, peak_viewers, total_views')
      .eq('id', sessionId)
      .maybeSingle();

    if (!session) {
      return NextResponse.json({ success: false, error: 'Session not found' }, { status: 404 });
    }

    const { error: insertErr } = await supabaseAdmin.from('live_viewer_events').insert({
      session_id: sessionId,
      anonymous_viewer_id: viewerId,
      event_type: eventType,
      product_id: productId || null,
      duration_seconds: durationSeconds ?? null,
      utm_source: utmSource || null,
      utm_medium: utmMedium || null,
      utm_campaign: utmCampaign || null,
    });

    if (insertErr) {
      logger.warn('Failed to insert live analytics event', insertErr);
    }

    // Update total_views & peak_viewers cleanly without high-frequency writes
    const sessionUpdates: Record<string, unknown> = {};
    if (eventType === 'join') {
      sessionUpdates.total_views = (Number(session.total_views) || 0) + 1;
    }
    if (
      typeof concurrentViewers === 'number' &&
      concurrentViewers > (Number(session.peak_viewers) || 0)
    ) {
      sessionUpdates.peak_viewers = concurrentViewers;
    }

    if (Object.keys(sessionUpdates).length > 0) {
      await supabaseAdmin
        .from('live_sessions')
        .update(sessionUpdates)
        .eq('id', sessionId);
    }

    return NextResponse.json({ success: true });
  } catch (error) {
    logger.error('POST /api/live/events error', error);
    return NextResponse.json({ success: false, error: 'Internal server error' }, { status: 500 });
  }
}
