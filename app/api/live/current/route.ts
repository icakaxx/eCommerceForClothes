export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

import { NextRequest, NextResponse } from 'next/server';
import { supabaseAdmin } from '@/lib/supabase/admin';
import { getStreamingProvider } from '@/lib/live/streaming-provider';
import { resolveLiveFeaturedProduct } from '@/lib/live/product-resolver';
import { logger } from '@/lib/logger';
import type { LiveSession, LiveFeaturedProduct, LiveChatMessage } from '@/lib/live/types';

export async function GET(request: NextRequest) {
  try {
    const { searchParams } = new URL(request.url);
    const requestedSessionId = searchParams.get('sessionId');

    let activeSession: LiveSession | null = null;

    if (requestedSessionId) {
      const { data } = await supabaseAdmin
        .from('live_sessions')
        .select('*')
        .eq('id', requestedSessionId)
        .maybeSingle();
      activeSession = (data as LiveSession | null) ?? null;
    }

    // Prefer currently LIVE session
    if (!activeSession) {
      const { data: liveData } = await supabaseAdmin
        .from('live_sessions')
        .select('*')
        .eq('status', 'live')
        .order('started_at', { ascending: false })
        .limit(1)
        .maybeSingle();
      activeSession = (liveData as LiveSession | null) ?? null;
    }

    // Fetch upcoming scheduled sessions
    const { data: upcomingData } = await supabaseAdmin
      .from('live_sessions')
      .select('*')
      .eq('status', 'scheduled')
      .order('scheduled_at', { ascending: true, nullsFirst: false })
      .limit(6);

    const upcomingSessions = (upcomingData as LiveSession[] | null) ?? [];

    // Fallback to next scheduled session if nothing is live
    if (!activeSession && upcomingSessions.length > 0) {
      activeSession = upcomingSessions[0];
    }

    // Fallback to most recent ended session for replay/history context if needed
    let lastEndedSession: LiveSession | null = null;
    if (!activeSession) {
      const { data: endedData } = await supabaseAdmin
        .from('live_sessions')
        .select('*')
        .eq('status', 'ended')
        .order('ended_at', { ascending: false })
        .limit(1)
        .maybeSingle();
      lastEndedSession = (endedData as LiveSession | null) ?? null;
    }

    const sessionForData = activeSession || lastEndedSession;
    const provider = getStreamingProvider(activeSession?.playback_configuration?.provider);
    const playback = activeSession
      ? provider.buildPlaybackUrls(activeSession.stream_path, activeSession.playback_configuration)
      : null;

    let featuredProduct: LiveFeaturedProduct | null = null;
    const featuredHistory: LiveFeaturedProduct[] = [];
    let messages: LiveChatMessage[] = [];
    let pinnedMessage: LiveChatMessage | null = null;

    if (sessionForData) {
      // Load featured products (active + recent history)
      const { data: featuredRows } = await supabaseAdmin
        .from('live_featured_products')
        .select('id, session_id, product_id, is_active, host_note, featured_at')
        .eq('session_id', sessionForData.id)
        .order('featured_at', { ascending: false })
        .limit(12);

      if (featuredRows && featuredRows.length > 0) {
        const activeRow = featuredRows.find((r: any) => r.is_active);
        if (activeRow) {
          featuredProduct = await resolveLiveFeaturedProduct(activeRow);
        }

        // Hydrate up to 6 distinct previously featured products for "Shop all shown"
        const seenProductIds = new Set<string>(featuredProduct ? [featuredProduct.productId] : []);
        for (const row of featuredRows) {
          if (seenProductIds.has(row.product_id)) continue;
          if (featuredHistory.length >= 6) break;
          seenProductIds.add(row.product_id);
          const hydrated = await resolveLiveFeaturedProduct(row);
          if (hydrated) featuredHistory.push(hydrated);
        }
      }

      // Load last 100 non-moderated chat messages
      const { data: chatRows } = await supabaseAdmin
        .from('live_chat_messages')
        .select('id, session_id, user_id, viewer_key, display_name, message, is_host, is_pinned, is_moderated, created_at')
        .eq('session_id', sessionForData.id)
        .eq('is_moderated', false)
        .order('created_at', { ascending: false })
        .limit(100);

      if (chatRows) {
        messages = [...(chatRows as LiveChatMessage[])].reverse();
      }

      // Load pinned message
      const { data: pinnedRow } = await supabaseAdmin
        .from('live_chat_messages')
        .select('id, session_id, user_id, viewer_key, display_name, message, is_host, is_pinned, is_moderated, created_at')
        .eq('session_id', sessionForData.id)
        .eq('is_pinned', true)
        .eq('is_moderated', false)
        .order('created_at', { ascending: false })
        .limit(1)
        .maybeSingle();

      pinnedMessage = (pinnedRow as LiveChatMessage | null) ?? null;
    }

    return NextResponse.json({
      success: true,
      session: activeSession,
      upcomingSessions,
      playback,
      featuredProduct,
      featuredHistory,
      messages,
      pinnedMessage,
      vapidPublicKey: process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY || null,
    });
  } catch (error) {
    logger.error('Failed to load current live state', error);
    return NextResponse.json(
      { success: false, error: 'Failed to load live session state' },
      { status: 500 }
    );
  }
}
