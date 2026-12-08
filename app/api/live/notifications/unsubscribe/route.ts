export const runtime = 'nodejs';

import { NextRequest, NextResponse } from 'next/server';
import { supabaseAdmin } from '@/lib/supabase/admin';
import { logger } from '@/lib/logger';

export async function GET(request: NextRequest) {
  const token = new URL(request.url).searchParams.get('token')?.trim();
  if (!token) {
    return new NextResponse('Missing unsubscribe token', { status: 400 });
  }

  await supabaseAdmin
    .from('live_notifications')
    .update({ is_active: false })
    .eq('unsubscribe_token', token);

  return new NextResponse(
    `<!doctype html><html lang="bg"><body style="font-family:sans-serif;max-width:480px;margin:64px auto;text-align:center;padding:24px;">
      <h2>Отписването е успешно</h2>
      <p>Вече няма да получавате напомняния за ModaBox LIVE.</p>
      <a href="/live" style="display:inline-block;margin-top:16px;color:#171717;">Към ModaBox LIVE</a>
    </body></html>`,
    { status: 200, headers: { 'Content-Type': 'text/html; charset=utf-8' } }
  );
}

export async function POST(request: NextRequest) {
  try {
    const body = (await request.json().catch(() => ({}))) as {
      endpoint?: string;
      token?: string;
    };

    if (!body.endpoint && !body.token) {
      return NextResponse.json(
        { success: false, error: 'Provide endpoint or token' },
        { status: 400 }
      );
    }

    if (body.endpoint) {
      await supabaseAdmin
        .from('live_notifications')
        .update({ is_active: false })
        .eq('endpoint', body.endpoint);
    } else if (body.token) {
      await supabaseAdmin
        .from('live_notifications')
        .update({ is_active: false })
        .eq('unsubscribe_token', body.token);
    }

    return NextResponse.json({ success: true });
  } catch (error) {
    logger.error('POST /api/live/notifications/unsubscribe error', error);
    return NextResponse.json(
      { success: false, error: 'Failed to unsubscribe' },
      { status: 500 }
    );
  }
}
