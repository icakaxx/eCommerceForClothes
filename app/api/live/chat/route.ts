export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

import { NextRequest, NextResponse } from 'next/server';
import { supabaseAdmin } from '@/lib/supabase/admin';
import { requireAdmin } from '@/lib/auth-admin';
import { getClientIp } from '@/lib/rateLimit';
import { checkLiveRateLimit } from '@/lib/live/rate-limit';
import { detectChatSpam, liveChatPostSchema } from '@/lib/live/chat-validation';
import { analyzeLiveChatProfanity } from '@/lib/live/profanity-filter';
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

    let { data, error } = await supabaseAdmin
      .from('live_chat_messages')
      .select(
        'id, session_id, user_id, viewer_key, display_name, message, is_host, is_pinned, is_moderated, is_flagged, flag_reason, created_at'
      )
      .eq('session_id', sessionId)
      .eq('is_moderated', false)
      .order('created_at', { ascending: false })
      .limit(100);

    // Graceful fallback if DB migration for is_flagged/flag_reason hasn't been applied on an environment yet
    if (error && /is_flagged|flag_reason/i.test(String(error.message ?? ''))) {
      const retry = await supabaseAdmin
        .from('live_chat_messages')
        .select(
          'id, session_id, user_id, viewer_key, display_name, message, is_host, is_pinned, is_moderated, created_at'
        )
        .eq('session_id', sessionId)
        .eq('is_moderated', false)
        .order('created_at', { ascending: false })
        .limit(100);
      data = retry.data as any;
      error = retry.error;
    }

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

    // Rate limiting (strict 3 messages/minute per unique user — survives page refresh & storage clearing)
    // & moderation restrictions for non-host viewers
    if (!isHost) {
      const ip = getClientIp(request);
      const rateLimitKeys = [
        `ip:${ip}`,
        `vk:${viewerKey}`,
        ...(userId ? [`uid:${userId}`] : []),
      ];

      // 1. Redis / sliding-window check across IP, viewerKey, and authenticated userId
      for (const rlKey of rateLimitKeys) {
        const rateCheck = await checkLiveRateLimit('chat', rlKey);
        if (!rateCheck.allowed) {
          const waitSec = rateCheck.retryAfterSeconds || 60;
          return NextResponse.json(
            {
              success: false,
              code: 'RATE_LIMITED',
              error: `Можете да изпращате до 3 съобщения в минута. Изчакайте ${waitSec} сек.`,
              retryAfter: waitSec,
            },
            {
              status: 429,
              headers: { 'Retry-After': String(waitSec) },
            }
          );
        }
      }

      // 2. Database-backed 60-second sliding-window count (backup if Redis is unreachable or cold start)
      const oneMinuteAgoIso = new Date(Date.now() - 60_000).toISOString();
      const { count: recentCount } = await supabaseAdmin
        .from('live_chat_messages')
        .select('id', { count: 'exact', head: true })
        .eq('session_id', sessionId)
        .eq('viewer_key', viewerKey)
        .gte('created_at', oneMinuteAgoIso);

      if ((recentCount ?? 0) >= 3) {
        return NextResponse.json(
          {
            success: false,
            code: 'RATE_LIMITED',
            error: 'Можете да изпращате до 3 съобщения в минута. Опитайте след малко.',
            retryAfter: 30,
          },
          {
            status: 429,
            headers: { 'Retry-After': '30' },
          }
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

    // Smart Bulgarian + Шльокавица + English profanity filter
    // Whole words -> automatically blocked; Part-of-word -> allowed but flagged for admin review
    const nameCheck = analyzeLiveChatProfanity(displayName, isHost);
    if (nameCheck.action === 'block') {
      return NextResponse.json(
        {
          success: false,
          code: 'PROFANITY_BLOCKED',
          error: 'Името съдържа непозволени думи. Моля, изберете друго име.',
        },
        { status: 400 }
      );
    }

    const profanityCheck = analyzeLiveChatProfanity(message, isHost);
    if (profanityCheck.action === 'block') {
      return NextResponse.json(
        {
          success: false,
          code: 'PROFANITY_BLOCKED',
          error: 'Съобщението съдържа нецензурни думи и не беше изпратено.',
        },
        { status: 400 }
      );
    }

    const isFlagged = profanityCheck.action === 'flag' || nameCheck.action === 'flag';
    const flagReason = profanityCheck.reason || nameCheck.reason || null;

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

    const insertPayload: Record<string, unknown> = {
      session_id: sessionId,
      user_id: validUserId,
      viewer_key: isHost ? 'host' : viewerKey,
      display_name: isHost ? displayName || 'ModaBox Host' : displayName,
      message,
      is_host: isHost,
      is_pinned: false,
      is_moderated: false,
      is_flagged: isFlagged,
      flag_reason: flagReason,
    };

    let { data: inserted, error: insertErr } = await supabaseAdmin
      .from('live_chat_messages')
      .insert(insertPayload)
      .select(
        'id, session_id, user_id, viewer_key, display_name, message, is_host, is_pinned, is_moderated, is_flagged, flag_reason, created_at'
      )
      .single();

    if (insertErr && /is_flagged|flag_reason/i.test(String(insertErr.message ?? ''))) {
      delete insertPayload.is_flagged;
      delete insertPayload.flag_reason;
      const retry = await supabaseAdmin
        .from('live_chat_messages')
        .insert(insertPayload)
        .select(
          'id, session_id, user_id, viewer_key, display_name, message, is_host, is_pinned, is_moderated, created_at'
        )
        .single();
      inserted = retry.data as any;
      insertErr = retry.error;
    }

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
