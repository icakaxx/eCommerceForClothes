import { z } from 'zod';

export const LIVE_CHAT_MAX_LENGTH = 300;
export const LIVE_DISPLAY_NAME_MAX_LENGTH = 40;

export function sanitizeChatText(input: string): string {
  return input
    .replace(/[\u0000-\u001F\u007F]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

const PROTOCOL_LINK_REGEX = /(?:https?|ftp):\/\/|mailto:|tel:/i;
const WWW_LINK_REGEX = /\bwww\.[a-z0-9-]+(?:\.[a-z]{2,})?/i;
const DOMAIN_LINK_REGEX =
  /(?:^|[\s(\[<"'`])(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+(?:bg|eu|com|net|org|io|co|me|tv|gg|ly|to|gl|uk|de|fr|it|es|ru|ua|ro|gr|tr|info|biz|xyz|top|shop|store|site|online|app|dev|live|link|click|club|vip|pro|cc|be|ch|at|nl|pl|cz|sk|hu|rs|mk|ai|page|news|blog|media|cloud|tech|space|fun|life|world|today|email|digital|agency|fashion|clothing|tiktok|insta)(?:[/?#][^\s]*)?(?=$|[\s)\]>"'`,!?;:])/i;
const OBFUSCATED_LINK_REGEX =
  /[a-z0-9-]+\s*[\[(]\s*(?:dot|\.)\s*[\])]\s*[a-z]{2,}/i;
const SHORTENER_OR_SOCIAL_REGEX =
  /\b(?:t\.me|wa\.me|bit\.ly|tinyurl\.com|youtu\.be|vm\.tiktok\.com|vt\.tiktok\.com|fb\.me|goo\.gl|rb\.gy|shorturl\.at)\b/i;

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

export function containsChatLink(message: string): boolean {
  return (
    PROTOCOL_LINK_REGEX.test(message) ||
    WWW_LINK_REGEX.test(message) ||
    DOMAIN_LINK_REGEX.test(message) ||
    OBFUSCATED_LINK_REGEX.test(message) ||
    SHORTENER_OR_SOCIAL_REGEX.test(message)
  );
}

export function detectChatSpam(message: string, isHost: boolean): string | null {
  if (isHost) return null;

  // Block any pasted links / URLs / domains in public chat
  if (containsChatLink(message)) {
    return 'Изпращането на линкове в чата не е позволено.';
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
