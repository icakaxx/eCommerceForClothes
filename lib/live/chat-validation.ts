import { z } from 'zod';

export const LIVE_CHAT_MAX_LENGTH = 300;
export const LIVE_DISPLAY_NAME_MAX_LENGTH = 40;

export function sanitizeChatText(input: string): string {
  return input
    .replace(/[\u0000-\u001F\u007F]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

const URL_SPAM_REGEX = /(https?:\/\/|www\.|[a-z0-9-]+\.(com|net|org|ru|xyz|top|shop)\b)/i;

export const liveChatPostSchema = z.object({
  sessionId: z.string().uuid('Invalid session ID'),
  viewerKey: z
    .string()
    .trim()
    .min(6, 'Invalid viewer identifier')
    .max(80, 'Invalid viewer identifier')
    .regex(/^[a-zA-Z0-9_-]+$/, 'Invalid viewer identifier format'),
  userId: z.string().uuid().optional().nullable(),
  displayName: z
    .string()
    .transform(sanitizeChatText)
    .pipe(
      z
        .string()
        .min(1, 'Display name is required')
        .max(LIVE_DISPLAY_NAME_MAX_LENGTH, `Max ${LIVE_DISPLAY_NAME_MAX_LENGTH} characters`)
    ),
  message: z
    .string()
    .transform(sanitizeChatText)
    .pipe(
      z
        .string()
        .min(1, 'Message cannot be empty')
        .max(LIVE_CHAT_MAX_LENGTH, `Max ${LIVE_CHAT_MAX_LENGTH} characters`)
    ),
});

export function detectChatSpam(message: string, isHost: boolean): string | null {
  if (isHost) return null;

  // Block external links in public chat to prevent phishing/spam
  if (URL_SPAM_REGEX.test(message)) {
    return 'Links are not allowed in live chat.';
  }

  // Block excessive character repetition (e.g., "aaaaaaaaaaaa")
  if (/(.)\1{9,}/u.test(message)) {
    return 'Please avoid repeating the same character excessively.';
  }

  return null;
}

export const liveAnalyticsEventSchema = z.object({
  sessionId: z.string().uuid(),
  viewerId: z.string().trim().min(4).max(80),
  eventType: z.enum([
    'join',
    'leave',
    'product_click',
    'add_to_cart',
    'checkout_start',
  ]),
  productId: z.string().uuid().optional().nullable(),
  durationSeconds: z.number().int().min(0).max(86400).optional().nullable(),
  concurrentViewers: z.number().int().min(0).max(100000).optional().nullable(),
  utmSource: z.string().trim().max(100).optional().nullable(),
  utmMedium: z.string().trim().max(100).optional().nullable(),
  utmCampaign: z.string().trim().max(100).optional().nullable(),
});
