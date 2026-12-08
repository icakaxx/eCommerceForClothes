export const runtime = 'nodejs';

import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { supabaseAdmin } from '@/lib/supabase/admin';
import { getClientIp } from '@/lib/rateLimit';
import { checkLiveRateLimit } from '@/lib/live/rate-limit';
import { logger } from '@/lib/logger';

const subscribeSchema = z.discriminatedUnion('channel', [
  z.object({
    channel: z.literal('web_push'),
    sessionId: z.string().uuid().optional().nullable(),
    userId: z.string().uuid().optional().nullable(),
    notificationType: z.enum(['upcoming', 'live_started', 'all']).optional(),
    subscription: z.object({
      endpoint: z.string().url().max(2000),
      keys: z.object({
        p256dh: z.string().min(10).max(500),
        auth: z.string().min(6).max(500),
      }),
    }),
  }),
  z.object({
    channel: z.literal('email'),
    sessionId: z.string().uuid().optional().nullable(),
    userId: z.string().uuid().optional().nullable(),
    notificationType: z.enum(['upcoming', 'live_started', 'all']).optional(),
    email: z.string().trim().email('Invalid email address').max(200),
  }),
]);

export async function POST(request: NextRequest) {
  try {
    const ip = getClientIp(request);
    const rate = await checkLiveRateLimit('subscribe', ip);
    if (!rate.allowed) {
      return NextResponse.json(
        { success: false, error: 'Too many subscription requests. Try again later.' },
        { status: 429 }
      );
    }

    const body = await request.json().catch(() => null);
    const parsed = subscribeSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        {
          success: false,
          error: parsed.error.issues[0]?.message || 'Invalid subscription payload',
        },
        { status: 400 }
      );
    }

    const data = parsed.data;
    let validUserId: string | null = null;
    if (data.userId) {
      const { data: u } = await supabaseAdmin
        .from('users')
        .select('userid')
        .eq('userid', data.userId)
        .maybeSingle();
      if (u?.userid) validUserId = u.userid;
    }

    if (data.channel === 'web_push') {
      const { data: existing } = await supabaseAdmin
        .from('live_notifications')
        .select('id, unsubscribe_token')
        .eq('endpoint', data.subscription.endpoint)
        .maybeSingle();

      if (existing) {
        await supabaseAdmin
          .from('live_notifications')
          .update({
            p256dh: data.subscription.keys.p256dh,
            auth_secret: data.subscription.keys.auth,
            session_id: data.sessionId || null,
            user_id: validUserId,
            notification_type: data.notificationType || 'all',
            is_active: true,
          })
          .eq('id', existing.id);

        return NextResponse.json({
          success: true,
          unsubscribeToken: existing.unsubscribe_token,
        });
      }

      const { data: inserted, error } = await supabaseAdmin
        .from('live_notifications')
        .insert({
          channel: 'web_push',
          endpoint: data.subscription.endpoint,
          p256dh: data.subscription.keys.p256dh,
          auth_secret: data.subscription.keys.auth,
          session_id: data.sessionId || null,
          user_id: validUserId,
          notification_type: data.notificationType || 'all',
          is_active: true,
        })
        .select('unsubscribe_token')
        .single();

      if (error) {
        logger.error('Failed to store web push subscription', error);
        return NextResponse.json(
          { success: false, error: 'Failed to save subscription' },
          { status: 500 }
        );
      }

      return NextResponse.json({
        success: true,
        unsubscribeToken: inserted.unsubscribe_token,
      });
    }

    // Email subscription
    const normalizedEmail = data.email.toLowerCase();
    let existingQuery = supabaseAdmin
      .from('live_notifications')
      .select('id, unsubscribe_token')
      .eq('channel', 'email')
      .ilike('email', normalizedEmail);

    if (data.sessionId) {
      existingQuery = existingQuery.eq('session_id', data.sessionId);
    } else {
      existingQuery = existingQuery.is('session_id', null);
    }

    const { data: existingEmail } = await existingQuery.maybeSingle();
    if (existingEmail) {
      await supabaseAdmin
        .from('live_notifications')
        .update({
          is_active: true,
          user_id: validUserId,
          notification_type: data.notificationType || 'all',
        })
        .eq('id', existingEmail.id);

      return NextResponse.json({
        success: true,
        unsubscribeToken: existingEmail.unsubscribe_token,
      });
    }

    const { data: insertedEmail, error: emailErr } = await supabaseAdmin
      .from('live_notifications')
      .insert({
        channel: 'email',
        email: normalizedEmail,
        session_id: data.sessionId || null,
        user_id: validUserId,
        notification_type: data.notificationType || 'all',
        is_active: true,
      })
      .select('unsubscribe_token')
      .single();

    if (emailErr) {
      logger.error('Failed to store email notification subscription', emailErr);
      return NextResponse.json(
        { success: false, error: 'Failed to save email reminder' },
        { status: 500 }
      );
    }

    return NextResponse.json({
      success: true,
      unsubscribeToken: insertedEmail.unsubscribe_token,
    });
  } catch (error) {
    logger.error('POST /api/live/notifications/subscribe error', error);
    return NextResponse.json(
      { success: false, error: 'Internal server error' },
      { status: 500 }
    );
  }
}
