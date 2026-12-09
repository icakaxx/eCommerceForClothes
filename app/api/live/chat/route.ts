export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

import { NextRequest, NextResponse } from 'next/server';
import { supabaseAdmin } from '@/lib/supabase/admin';
import { requireAdmin } from '@/lib/auth-admin';
import { getClientIp } from '@/lib/rateLimit';
import { checkLiveRateLimit } from '@/lib/live/rate-limit';
import { detectChatSpam, liveChatPostSchema } from '@/lib/live/chat-validation';
import { logger } from '@/lib/logger';

export async function GET(request: NextRequest) {
  try {
    const { searchParams } = new URL(request.url);
    const sessionId = searchParams.get('sessionId');
    if (!sessionId) {
      return NextResponse.json(
        { success: false, error: 'Missing sessionId' },
        { status: 400 }
      );
    }

    const { data, error } = await supabaseAdmin
      .from('live_chat_messages')
      .select(
        'id, session_id, user_id, viewer_key, display_name, message, is_host, is_pinned, is_moderated, created_at'
      )
      .eq('session_id', sessionId)
      .eq('is_moderated', false)
      .order('created_at', { ascending: false })
      .limit(100);

    if (error) {
      logger.error('Failed to fetch live chat messages', error);
      return NextResponse.json(
        { success: false, error: 'Failed to load chat' },
        { status: 500 }
      );
    }

    const messages = [...(data || [])].reverse();
    const pinnedMessage = messages.find((m: any) => m.is_pinned) || null;

    return NextResponse.json({
      success: true,
      messages,
      pinnedMessage,
    });
  } catch (error) {
    logger.error('GET /api/live/chat error', error);
    return NextResponse.json(
      { success: false, error: 'Internal server error' },
      { status: 500 }
    );
  }
}

export async function POST(request: NextRequest) {
  try {
    const rawBody = await request.json().catch(() => null);
    const parsed = liveChatPostSchema.safeParse(rawBody);
    if (!parsed.success) {
      return NextResponse.json(
        {
          success: false,
          error: parsed.error.issues[0]?.message || 'Invalid chat payload',
        },
        { status: 400 }
      );
    }

    const { sessionId, viewerKey, userId, displayName, message } = parsed.data;

    // Detect if sender is an authenticated Admin/Host
    let isHost = false;
    if (request.headers.get('authorization')?.startsWith('Bearer ')) {
      try {
        await requireAdmin(request);
        isHost = true;
      } catch {
        isHost = false;
      }
    }

    // Load session to verify existence and chat_enabled flag
    const { data: session, error: sessionErr } = await supabaseAdmin
      .from('live_sessions')
      .select('id, status, chat_enabled')
      .eq('id', sessionId)
      .maybeSingle();

    if (sessionErr || !session) {
      return NextResponse.json(
        { success: false, error: 'Live session not found' },
        { status: 404 }
      );
    }

    if (!isHost && !session.chat_enabled) {
      return NextResponse.json(
        {
          success: false,
          code: 'CHAT_DISABLED',
          error: 'Chat is temporarily paused by the host.',
        },
        { status: 403 }
      );
    }

    // Rate limiting & moderation restrictions for non-host viewers
    if (!isHost) {
      const ip = getClientIp(request);
      const rateCheck = await checkLiveRateLimit('chat', `${ip}:${viewerKey}`);
      if (!rateCheck.allowed) {
        return NextResponse.json(
          {
            success: false,
            code: 'RATE_LIMITED',
            error: `Too many messages. Please wait ${rateCheck.retryAfterSeconds || 5}s.`,
            retryAfter: rateCheck.retryAfterSeconds,
          },
          { status: 429 }
        );
      }

      // Check active chat restrictions (session-specific or global)
      const nowIso = new Date().toISOString();
      const { data: restrictions } = await supabaseAdmin
        .from('live_chat_restrictions')
        .select('id, expires_at, session_id')
        .eq('viewer_key', viewerKey)
        .or(`session_id.is.null,session_id.eq.${sessionId}`)
        .or(`expires_at.is.null,expires_at.gt.${nowIso}`)
        .limit(1);

      if (restrictions && restrictions.length > 0) {
        return NextResponse.json(
          {
            success: false,
            code: 'USER_RESTRICTED',
            error: 'You are temporarily restricted from commenting in this broadcast.',
          },
          { status: 403 }
        );
      }
    }

    // Spam & link filter
    const spamReason = detectChatSpam(message, isHost);
    if (spamReason) {
      return NextResponse.json(
        { success: false, code: 'SPAM_BLOCKED', error: spamReason },
        { status: 400 }
      );
    }

    // Verify optional customer userId exists so FK never fails
    let validUserId: string | null = null;
    if (userId && !isHost) {
      const { data: existingUser } = await supabaseAdmin
        .from('users')
        .select('userid')
        .eq('userid', userId)
        .maybeSingle();
      if (existingUser?.userid) {
        validUserId = existingUser.userid;
      }
    }

    const { data: inserted, error: insertErr } = await supabaseAdmin
      .from('live_chat_messages')
      .insert({
        session_id: sessionId,
        user_id: validUserId,
        viewer_key: isHost ? 'host' : viewerKey,
        display_name: isHost ? displayName || 'ModaBox Host' : displayName,
        message,
        is_host: isHost,
        is_pinned: false,
        is_moderated: false,
      })
      .select(
        'id, session_id, user_id, viewer_key, display_name, message, is_host, is_pinned, is_moderated, created_at'
      )
      .single();

    if (insertErr || !inserted) {
      logger.error('Failed to insert live chat message', insertErr);
      return NextResponse.json(
        { success: false, error: 'Failed to send message' },
        { status: 500 }
      );
    }

    return NextResponse.json({ success: true, message: inserted }, { status: 201 });
  } catch (error) {
    logger.error('POST /api/live/chat error', error);
    return NextResponse.json(
      { success: false, error: 'Internal server error' },
      { status: 500 }
    );
  }
}
