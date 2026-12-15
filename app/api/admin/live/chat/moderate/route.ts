export const runtime = 'nodejs';

import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { withAdminAuth } from '@/lib/admin-api-auth';
import { supabaseAdmin } from '@/lib/supabase/admin';
import { logger } from '@/lib/logger';

const moderateSchema = z.discriminatedUnion('action', [
  z.object({
    action: z.literal('delete'),
    messageId: z.string().uuid(),
  }),
  z.object({
    action: z.literal('dismiss_flag'),
    messageId: z.string().uuid(),
  }),
  z.object({
    action: z.literal('pin'),
    sessionId: z.string().uuid(),
    messageId: z.string().uuid(),
  }),
  z.object({
    action: z.literal('unpin'),
    sessionId: z.string().uuid(),
  }),
  z.object({
    action: z.literal('restrict'),
    sessionId: z.string().uuid().optional().nullable(),
    viewerKey: z.string().trim().min(3).max(80),
    displayName: z.string().trim().max(40).optional().nullable(),
    reason: z.string().trim().max(200).optional().nullable(),
    durationMinutes: z.number().int().min(1).max(1440).optional().nullable(),
  }),
  z.object({
    action: z.literal('unrestrict'),
    restrictionId: z.string().uuid(),
  }),
]);

export async function GET(request: NextRequest) {
  return withAdminAuth(request, async () => {
    const sessionId = new URL(request.url).searchParams.get('sessionId');
    let query = supabaseAdmin
      .from('live_chat_restrictions')
      .select('*')
      .order('created_at', { ascending: false })
      .limit(50);

    if (sessionId) {
      query = query.or(`session_id.is.null,session_id.eq.${sessionId}`);
    }

    const { data, error } = await query;
    if (error) {
      return NextResponse.json(
        { success: false, error: 'Failed to load restrictions' },
        { status: 500 }
      );
    }
    return NextResponse.json({ success: true, restrictions: data || [] });
  });
}

export async function POST(request: NextRequest) {
  return withAdminAuth(request, async (admin) => {
    try {
      const body = await request.json().catch(() => null);
      const parsed = moderateSchema.safeParse(body);
      if (!parsed.success) {
        return NextResponse.json(
          { success: false, error: parsed.error.issues[0]?.message || 'Invalid moderation request' },
          { status: 400 }
        );
      }

      const data = parsed.data;

      if (data.action === 'delete') {
        // Blank out message text so Realtime UPDATE broadcasts instant removal without leaking moderated text
        let { error } = await supabaseAdmin
          .from('live_chat_messages')
          .update({
            is_moderated: true,
            is_pinned: false,
            is_flagged: false,
            message: '[removed]',
            moderated_by: admin.id,
          })
          .eq('id', data.messageId);

        if (error && /is_flagged/i.test(String(error.message ?? ''))) {
          const retry = await supabaseAdmin
            .from('live_chat_messages')
            .update({
              is_moderated: true,
              is_pinned: false,
              message: '[removed]',
              moderated_by: admin.id,
            })
            .eq('id', data.messageId);
          error = retry.error;
        }

        if (error) {
          logger.error('Failed to moderate chat message', error);
          return NextResponse.json({ success: false, error: 'Failed to delete message' }, { status: 500 });
        }
        return NextResponse.json({ success: true });
      }

      if (data.action === 'dismiss_flag') {
        const { error } = await supabaseAdmin
          .from('live_chat_messages')
          .update({
            is_flagged: false,
            flag_reason: null,
          })
          .eq('id', data.messageId);

        if (error && !/is_flagged|flag_reason/i.test(String(error.message ?? ''))) {
          logger.error('Failed to dismiss chat flag', error);
          return NextResponse.json({ success: false, error: 'Failed to dismiss flag' }, { status: 500 });
        }
        return NextResponse.json({ success: true });
      }

      if (data.action === 'pin') {
        await supabaseAdmin
          .from('live_chat_messages')
          .update({ is_pinned: false })
          .eq('session_id', data.sessionId)
          .eq('is_pinned', true);

        const { error } = await supabaseAdmin
          .from('live_chat_messages')
          .update({ is_pinned: true })
          .eq('id', data.messageId)
          .eq('session_id', data.sessionId)
          .eq('is_moderated', false);

        if (error) {
          logger.error('Failed to pin chat message', error);
          return NextResponse.json({ success: false, error: 'Failed to pin message' }, { status: 500 });
        }
        return NextResponse.json({ success: true });
      }

      if (data.action === 'unpin') {
        await supabaseAdmin
          .from('live_chat_messages')
          .update({ is_pinned: false })
          .eq('session_id', data.sessionId)
          .eq('is_pinned', true);

        return NextResponse.json({ success: true });
      }

      if (data.action === 'restrict') {
        if (data.viewerKey === 'host') {
          return NextResponse.json(
            { success: false, error: 'Cannot restrict the host' },
            { status: 400 }
          );
        }

        const expiresAt = data.durationMinutes
          ? new Date(Date.now() + data.durationMinutes * 60_000).toISOString()
          : null;

        const { data: restriction, error } = await supabaseAdmin
          .from('live_chat_restrictions')
          .insert({
            session_id: data.sessionId || null,
            viewer_key: data.viewerKey,
            display_name: data.displayName || null,
            reason: data.reason || 'Moderated by host',
            expires_at: expiresAt,
            created_by: admin.id,
          })
          .select('*')
          .single();

        if (error) {
          logger.error('Failed to restrict viewer', error);
          return NextResponse.json({ success: false, error: 'Failed to restrict user' }, { status: 500 });
        }
        return NextResponse.json({ success: true, restriction });
      }

      if (data.action === 'unrestrict') {
        await supabaseAdmin
          .from('live_chat_restrictions')
          .delete()
          .eq('id', data.restrictionId);
        return NextResponse.json({ success: true });
      }

      return NextResponse.json({ success: false, error: 'Unsupported action' }, { status: 400 });
    } catch (err) {
      logger.error('POST /api/admin/live/chat/moderate error', err);
      return NextResponse.json({ success: false, error: 'Internal server error' }, { status: 500 });
    }
  });
}
