export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { withAdminAuth } from '@/lib/admin-api-auth';
import { supabaseAdmin } from '@/lib/supabase/admin';
import { getOrCreateStreamCredential } from '@/lib/live/stream-credentials';
import { getStreamingProvider, sanitizeStreamPath } from '@/lib/live/streaming-provider';
import { logger } from '@/lib/logger';
import type { LiveSession } from '@/lib/live/types';

const createSessionSchema = z.object({
  title: z.string().trim().min(2).max(120),
  description: z.string().trim().max(500).optional().nullable(),
  streamPath: z.string().trim().max(60).optional(),
  scheduledAt: z.string().datetime().optional().nullable(),
  startImmediately: z.boolean().optional(),
  customHlsUrl: z.string().trim().url().optional().nullable().or(z.literal('')),
  customWebRtcUrl: z.string().trim().url().optional().nullable().or(z.literal('')),
  orientation: z.enum(['landscape', 'portrait']).optional(),
});

const patchSessionSchema = z.object({
  sessionId: z.string().uuid(),
  action: z.enum(['start', 'stop', 'toggle_chat', 'update']),
  chatEnabled: z.boolean().optional(),
  title: z.string().trim().min(2).max(120).optional(),
  description: z.string().trim().max(500).optional().nullable(),
  scheduledAt: z.string().datetime().optional().nullable(),
  customHlsUrl: z.string().trim().url().optional().nullable().or(z.literal('')),
  customWebRtcUrl: z.string().trim().url().optional().nullable().or(z.literal('')),
  orientation: z.enum(['landscape', 'portrait']).optional(),
});

export async function GET(request: NextRequest) {
  return withAdminAuth(request, async (admin) => {
    try {
      const { data: sessions, error } = await supabaseAdmin
        .from('live_sessions')
        .select('*')
        .order('created_at', { ascending: false })
        .limit(30);

      if (error) {
        logger.error('Failed to list live sessions', error);
        return NextResponse.json(
          { success: false, error: 'Failed to load sessions' },
          { status: 500 }
        );
      }

      const list = (sessions as LiveSession[] | null) ?? [];
      const activeSession =
        list.find((s) => s.status === 'live') ||
        list.find((s) => s.status === 'scheduled') ||
        list[0] ||
        null;

      const streamPath = activeSession?.stream_path || 'modabox-live';
      const ingest = await getOrCreateStreamCredential(streamPath, admin.id);
      const provider = getStreamingProvider(activeSession?.playback_configuration?.provider);
      const playback = provider.buildPlaybackUrls(
        streamPath,
        activeSession?.playback_configuration
      );

      const { data: notifRows } = await supabaseAdmin
        .from('live_notifications')
        .select('channel')
        .eq('is_active', true);

      const pushSubscribers = (notifRows || []).filter((r: any) => r.channel === 'web_push').length;
      const emailSubscribers = (notifRows || []).filter((r: any) => r.channel === 'email').length;

      return NextResponse.json({
        success: true,
        sessions: list,
        activeSession,
        ingest,
        playback,
        subscribers: {
          push: pushSubscribers,
          email: emailSubscribers,
          total: pushSubscribers + emailSubscribers,
        },
      });
    } catch (err) {
      logger.error('GET /api/admin/live/sessions error', err);
      return NextResponse.json(
        { success: false, error: 'Internal server error' },
        { status: 500 }
      );
    }
  });
}

export async function POST(request: NextRequest) {
  return withAdminAuth(request, async (admin) => {
    try {
      const body = await request.json().catch(() => null);
      const parsed = createSessionSchema.safeParse(body);
      if (!parsed.success) {
        return NextResponse.json(
          { success: false, error: parsed.error.issues[0]?.message || 'Invalid session data' },
          { status: 400 }
        );
      }

      const input = parsed.data;
      const streamPath = sanitizeStreamPath(input.streamPath || 'modabox-live');
      const nowIso = new Date().toISOString();

      // If starting immediately, cleanly end any currently live session first
      if (input.startImmediately) {
        await supabaseAdmin
          .from('live_sessions')
          .update({ status: 'ended', ended_at: nowIso, updated_at: nowIso })
          .eq('status', 'live');
      }

      const playbackConfig = {
        provider: 'mediamtx',
        customHlsUrl: input.customHlsUrl || null,
        customWebRtcUrl: input.customWebRtcUrl || null,
        orientation: input.orientation || 'landscape',
      };

      const { data: created, error } = await supabaseAdmin
        .from('live_sessions')
        .insert({
          title: input.title,
          description: input.description || null,
          status: input.startImmediately ? 'live' : 'scheduled',
          stream_path: streamPath,
          playback_configuration: playbackConfig,
          chat_enabled: true,
          scheduled_at: input.scheduledAt || null,
          started_at: input.startImmediately ? nowIso : null,
          created_by: admin.id,
          updated_at: nowIso,
        })
        .select('*')
        .single();

      if (error || !created) {
        logger.error('Failed to create live session', error);
        return NextResponse.json(
          { success: false, error: 'Failed to create session' },
          { status: 500 }
        );
      }

      // Ensure publish credential exists for this stream path
      await getOrCreateStreamCredential(streamPath, admin.id);

      return NextResponse.json({ success: true, session: created }, { status: 201 });
    } catch (err) {
      logger.error('POST /api/admin/live/sessions error', err);
      return NextResponse.json(
        { success: false, error: 'Internal server error' },
        { status: 500 }
      );
    }
  });
}

export async function PATCH(request: NextRequest) {
  return withAdminAuth(request, async () => {
    try {
      const body = await request.json().catch(() => null);
      const parsed = patchSessionSchema.safeParse(body);
      if (!parsed.success) {
        return NextResponse.json(
          { success: false, error: parsed.error.issues[0]?.message || 'Invalid update payload' },
          { status: 400 }
        );
      }

      const input = parsed.data;
      const nowIso = new Date().toISOString();

      const { data: existing, error: fetchErr } = await supabaseAdmin
        .from('live_sessions')
        .select('*')
        .eq('id', input.sessionId)
        .maybeSingle();

      if (fetchErr || !existing) {
        return NextResponse.json(
          { success: false, error: 'Live session not found' },
          { status: 404 }
        );
      }

      const updates: Record<string, unknown> = { updated_at: nowIso };

      if (input.action === 'start') {
        await supabaseAdmin
          .from('live_sessions')
          .update({ status: 'ended', ended_at: nowIso, updated_at: nowIso })
          .eq('status', 'live')
          .neq('id', input.sessionId);

        updates.status = 'live';
        updates.started_at = existing.started_at || nowIso;
        updates.ended_at = null;
      } else if (input.action === 'stop') {
        updates.status = 'ended';
        updates.ended_at = nowIso;
      } else if (input.action === 'toggle_chat') {
        updates.chat_enabled =
          typeof input.chatEnabled === 'boolean' ? input.chatEnabled : !existing.chat_enabled;
      } else if (input.action === 'update') {
        if (input.title !== undefined) updates.title = input.title;
        if (input.description !== undefined) updates.description = input.description;
        if (input.scheduledAt !== undefined) updates.scheduled_at = input.scheduledAt;

        const prevCfg = (existing.playback_configuration || {}) as Record<string, unknown>;
        updates.playback_configuration = {
          ...prevCfg,
          ...(input.customHlsUrl !== undefined
            ? { customHlsUrl: input.customHlsUrl || null }
            : {}),
          ...(input.customWebRtcUrl !== undefined
            ? { customWebRtcUrl: input.customWebRtcUrl || null }
            : {}),
          ...(input.orientation !== undefined ? { orientation: input.orientation } : {}),
        };
      }

      const { data: updated, error: updateErr } = await supabaseAdmin
        .from('live_sessions')
        .update(updates)
        .eq('id', input.sessionId)
        .select('*')
        .single();

      if (updateErr || !updated) {
        logger.error('Failed to update live session', updateErr);
        return NextResponse.json(
          { success: false, error: 'Failed to update session' },
          { status: 500 }
        );
      }

      return NextResponse.json({ success: true, session: updated });
    } catch (err) {
      logger.error('PATCH /api/admin/live/sessions error', err);
      return NextResponse.json(
        { success: false, error: 'Internal server error' },
        { status: 500 }
      );
    }
  });
}
