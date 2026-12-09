import 'server-only';

import * as webpush from 'web-push';
import { Resend } from 'resend';
import { supabaseAdmin } from '@/lib/supabase/admin';
import { logger } from '@/lib/logger';

let vapidInitialized = false;

function ensureVapidConfigured(): boolean {
  const publicKey = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY?.trim();
  const privateKey = process.env.VAPID_PRIVATE_KEY?.trim();
  const subject =
    process.env.VAPID_SUBJECT?.trim() ||
    `mailto:${process.env.CONTACT_EMAIL || 'poruchki@modabox.eu'}`;

  if (!publicKey || !privateKey) {
    return false;
  }

  if (!vapidInitialized) {
    webpush.setVapidDetails(subject, publicKey, privateKey);
    vapidInitialized = true;
  }
  return true;
}

export interface LiveNotificationDispatchResult {
  pushSent: number;
  pushFailed: number;
  pushDeactivated: number;
  emailSent: number;
  emailFailed: number;
  vapidConfigured: boolean;
  resendConfigured: boolean;
}

export async function dispatchLiveNotificationCampaign(params: {
  sessionId?: string | null;
  type: 'upcoming' | 'live_started';
  title: string;
  body: string;
  url?: string;
}): Promise<LiveNotificationDispatchResult> {
  const siteUrl = (process.env.NEXT_PUBLIC_SITE_URL || 'https://modabox.eu').replace(/\/+$/, '');
  const targetUrl = params.url || `${siteUrl}/live`;

  const result: LiveNotificationDispatchResult = {
    pushSent: 0,
    pushFailed: 0,
    pushDeactivated: 0,
    emailSent: 0,
    emailFailed: 0,
    vapidConfigured: ensureVapidConfigured(),
    resendConfigured: Boolean(process.env.RESEND_API_KEY),
  };

  let query = supabaseAdmin
    .from('live_notifications')
    .select('id, channel, endpoint, p256dh, auth_secret, email, unsubscribe_token, notification_type')
    .eq('is_active', true);

  if (params.sessionId) {
    query = query.or(`session_id.is.null,session_id.eq.${params.sessionId}`);
  }

  const { data: subscribers, error } = await query;
  if (error || !subscribers || subscribers.length === 0) {
    return result;
  }

  const matching = subscribers.filter(
    (s: any) => s.notification_type === 'all' || s.notification_type === params.type
  );

  // 1. Web Push dispatch
  const pushSubs = matching.filter(
    (s: any) => s.channel === 'web_push' && s.endpoint && s.p256dh && s.auth_secret
  );

  if (result.vapidConfigured && pushSubs.length > 0) {
    const payload = JSON.stringify({
      title: params.title,
      body: params.body,
      url: targetUrl,
      tag: `modabox-live-${params.type}`,
    });

    await Promise.all(
      pushSubs.map(async (sub: any) => {
        try {
          await webpush.sendNotification(
            {
              endpoint: sub.endpoint,
              keys: {
                p256dh: sub.p256dh,
                auth: sub.auth_secret,
              },
            },
            payload
          );
          result.pushSent += 1;
          await supabaseAdmin
            .from('live_notifications')
            .update({ last_notified_at: new Date().toISOString() })
            .eq('id', sub.id);
        } catch (err: any) {
          result.pushFailed += 1;
          const statusCode = err?.statusCode;
          // Clean up expired / revoked browser subscriptions (404 / 410)
          if (statusCode === 404 || statusCode === 410) {
            result.pushDeactivated += 1;
            await supabaseAdmin
              .from('live_notifications')
              .update({ is_active: false })
              .eq('id', sub.id);
          } else {
            logger.warn('Web push send failed', { statusCode });
          }
        }
      })
    );
  }

  // 2. Email reminders via existing Resend integration
  const emailSubs = matching.filter((s: any) => s.channel === 'email' && s.email);
  if (result.resendConfigured && emailSubs.length > 0) {
    const resend = new Resend(process.env.RESEND_API_KEY);
    const fromEmail = process.env.RESEND_FROM_EMAIL || 'poruchki@modabox.eu';
    const fromName = process.env.RESEND_FROM_NAME || 'ModaBox';

    // Deduplicate by lowercase email
    const uniqueByEmail = new Map<string, any>();
    for (const sub of emailSubs) {
      uniqueByEmail.set(String(sub.email).toLowerCase(), sub);
    }

    for (const sub of uniqueByEmail.values()) {
      const unsubUrl = `${siteUrl}/api/live/notifications/unsubscribe?token=${encodeURIComponent(sub.unsubscribe_token)}`;
      try {
        await resend.emails.send({
          from: `${fromName} <${fromEmail}>`,
          to: sub.email,
          subject: params.title,
          html: `
            <div style="font-family: Arial, sans-serif; max-width: 560px; margin: 0 auto; padding: 24px; color: #171717;">
              <h2 style="margin: 0 0 12px; font-size: 22px;">${params.title}</h2>
              <p style="margin: 0 0 20px; font-size: 15px; line-height: 1.5; color: #404040;">${params.body}</p>
              <a href="${targetUrl}" style="display: inline-block; padding: 12px 24px; background: #171717; color: #ffffff; text-decoration: none; border-radius: 8px; font-weight: 600;">
                Гледай ModaBox LIVE
              </a>
              <p style="margin-top: 28px; font-size: 12px; color: #737373;">
                Получавате това известие, защото се абонирахте за ModaBox LIVE.
                <a href="${unsubUrl}" style="color: #737373;">Отписване</a>
              </p>
            </div>
          `,
        });
        result.emailSent += 1;
        await supabaseAdmin
          .from('live_notifications')
          .update({ last_notified_at: new Date().toISOString() })
          .eq('id', sub.id);
      } catch (err) {
        result.emailFailed += 1;
        logger.warn('Failed to send LIVE email reminder', err);
      }
    }
  }

  return result;
}
