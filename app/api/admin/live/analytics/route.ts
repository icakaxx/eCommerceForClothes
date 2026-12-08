export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

import { NextRequest, NextResponse } from 'next/server';
import { withAdminAuth } from '@/lib/admin-api-auth';
import { supabaseAdmin } from '@/lib/supabase/admin';
import { logger } from '@/lib/logger';
import type { LiveAnalyticsSummary } from '@/lib/live/types';

export async function GET(request: NextRequest) {
  return withAdminAuth(request, async () => {
    try {
      const sessionId = new URL(request.url).searchParams.get('sessionId');

      let sessionsQuery = supabaseAdmin
        .from('live_sessions')
        .select('id, peak_viewers, total_views');
      if (sessionId) {
        sessionsQuery = sessionsQuery.eq('id', sessionId);
      }

      let eventsQuery = supabaseAdmin
        .from('live_viewer_events')
        .select(
          'session_id, anonymous_viewer_id, event_type, revenue_amount, duration_seconds, utm_source, utm_medium, utm_campaign'
        );
      if (sessionId) {
        eventsQuery = eventsQuery.eq('session_id', sessionId);
      }

      let chatQuery = supabaseAdmin
        .from('live_chat_messages')
        .select('id', { count: 'exact', head: true })
        .eq('is_moderated', false);
      if (sessionId) {
        chatQuery = chatQuery.eq('session_id', sessionId);
      }

      let ordersQuery = supabaseAdmin
        .from('orders')
        .select('orderid, total, utm_source, utm_campaign')
        .not('live_session_id', 'is', null);
      if (sessionId) {
        ordersQuery = ordersQuery.eq('live_session_id', sessionId);
      }

      const [
        { data: sessions },
        { data: events },
        { count: chatCount },
        { data: attributedOrders },
      ] = await Promise.all([sessionsQuery, eventsQuery, chatQuery, ordersQuery]);

      const eventList = events || [];
      const joinEvents = eventList.filter((e: any) => e.event_type === 'join');
      const leaveEvents = eventList.filter(
        (e: any) => e.event_type === 'leave' && typeof e.duration_seconds === 'number'
      );

      const uniqueViewerSet = new Set(
        eventList.map((e: any) => e.anonymous_viewer_id).filter(Boolean)
      );

      const peakViewers = (sessions || []).reduce(
        (max: number, s: any) => Math.max(max, Number(s.peak_viewers) || 0),
        0
      );
      const totalViewers =
        joinEvents.length ||
        (sessions || []).reduce((sum: number, s: any) => sum + (Number(s.total_views) || 0), 0);

      const averageDurationSeconds =
        leaveEvents.length > 0
          ? Math.round(
              leaveEvents.reduce((sum: number, e: any) => sum + Number(e.duration_seconds || 0), 0) /
                leaveEvents.length
            )
          : 0;

      const productClicks = eventList.filter((e: any) => e.event_type === 'product_click').length;
      const addToCartEvents = eventList.filter((e: any) => e.event_type === 'add_to_cart').length;
      const checkoutStarts = eventList.filter((e: any) => e.event_type === 'checkout_start').length;

      const orderRows = attributedOrders || [];
      const ordersCount = orderRows.length;
      const revenueEur = Number(
        orderRows.reduce((sum: number, o: any) => sum + (Number(o.total) || 0), 0).toFixed(2)
      );

      const uniqueViewers = uniqueViewerSet.size;
      const conversionRatePercent =
        uniqueViewers > 0 ? Number(((ordersCount / uniqueViewers) * 100).toFixed(2)) : 0;

      // Traffic source breakdown (TikTok, Instagram, Direct, etc.)
      const sourceMap = new Map<
        string,
        {
          source: string;
          medium: string;
          campaign: string;
          joins: number;
          orders: number;
          revenueEur: number;
        }
      >();

      const getBucket = (source?: string | null, medium?: string | null, campaign?: string | null) => {
        const s = (source || 'direct').toLowerCase();
        const m = (medium || '-').toLowerCase();
        const c = (campaign || '-').toLowerCase();
        const key = `${s}|${m}|${c}`;
        let bucket = sourceMap.get(key);
        if (!bucket) {
          bucket = { source: s, medium: m, campaign: c, joins: 0, orders: 0, revenueEur: 0 };
          sourceMap.set(key, bucket);
        }
        return bucket;
      };

      for (const e of joinEvents) {
        getBucket(e.utm_source, e.utm_medium, e.utm_campaign).joins += 1;
      }

      for (const o of orderRows) {
        const b = getBucket(o.utm_source, '-', o.utm_campaign);
        b.orders += 1;
        b.revenueEur = Number((b.revenueEur + (Number(o.total) || 0)).toFixed(2));
      }

      const summary: LiveAnalyticsSummary = {
        sessionId: sessionId || null,
        totalViewers,
        uniqueViewers,
        peakViewers,
        averageDurationSeconds,
        chatMessages: chatCount || 0,
        productClicks,
        addToCartEvents,
        checkoutStarts,
        ordersCount,
        conversionRatePercent,
        revenueEur,
        trafficSources: Array.from(sourceMap.values()).sort((a, b) => b.joins - a.joins),
      };

      return NextResponse.json({ success: true, analytics: summary });
    } catch (error) {
      logger.error('GET /api/admin/live/analytics error', error);
      return NextResponse.json(
        { success: false, error: 'Failed to load live analytics' },
        { status: 500 }
      );
    }
  });
}
