import 'server-only';

import { Ratelimit } from '@upstash/ratelimit';
import { Redis } from '@upstash/redis';
import { logger } from '@/lib/logger';

type LiveLimiterKind = 'chat' | 'analytics' | 'subscribe';

interface RateLimitResult {
  allowed: boolean;
  retryAfterSeconds?: number;
}

const memoryBuckets = new Map<string, number[]>();

let redisLimiters: Record<LiveLimiterKind, Ratelimit> | null = null;

try {
  if (process.env.UPSTASH_REDIS_REST_URL && process.env.UPSTASH_REDIS_REST_TOKEN) {
    const redis = new Redis({
      url: process.env.UPSTASH_REDIS_REST_URL,
      token: process.env.UPSTASH_REDIS_REST_TOKEN,
    });

    redisLimiters = {
      // Max 3 messages per 60 seconds per unique viewer/IP (refresh-proof)
      chat: new Ratelimit({
        redis,
        limiter: Ratelimit.slidingWindow(3, '1 m'),
        prefix: 'ratelimit:live:chat:v2',
      }),
      // Max 30 analytics events per minute per IP
      analytics: new Ratelimit({
        redis,
        limiter: Ratelimit.slidingWindow(30, '60 s'),
        prefix: 'ratelimit:live:analytics',
      }),
      // Max 10 notification subscribe calls per 10 minutes per IP
      subscribe: new Ratelimit({
        redis,
        limiter: Ratelimit.slidingWindow(10, '10 m'),
        prefix: 'ratelimit:live:subscribe',
      }),
    };
  }
} catch (error) {
  logger.error('Failed to initialize Upstash live rate limiters', error);
}

const FALLBACK_WINDOWS: Record<LiveLimiterKind, { max: number; windowMs: number }> = {
  chat: { max: 3, windowMs: 60_000 },
  analytics: { max: 30, windowMs: 60_000 },
  subscribe: { max: 10, windowMs: 600_000 },
};

function checkMemoryRateLimit(kind: LiveLimiterKind, identifier: string): RateLimitResult {
  const { max, windowMs } = FALLBACK_WINDOWS[kind];
  const key = `${kind}:${identifier}`;
  const now = Date.now();
  const timestamps = (memoryBuckets.get(key) || []).filter((ts) => now - ts < windowMs);

  if (timestamps.length >= max) {
    const oldest = timestamps[0];
    const retryAfterSeconds = Math.max(1, Math.ceil((oldest + windowMs - now) / 1000));
    memoryBuckets.set(key, timestamps);
    return { allowed: false, retryAfterSeconds };
  }

  timestamps.push(now);
  memoryBuckets.set(key, timestamps);

  // Prevent unbounded growth in long-lived dev processes
  if (memoryBuckets.size > 5000) {
    memoryBuckets.clear();
  }

  return { allowed: true };
}

export async function checkLiveRateLimit(
  kind: LiveLimiterKind,
  identifier: string
): Promise<RateLimitResult> {
  if (redisLimiters?.[kind]) {
    try {
      const result = await redisLimiters[kind].limit(identifier);
      if (!result.success) {
        return {
          allowed: false,
          retryAfterSeconds: Math.max(1, Math.ceil((result.reset - Date.now()) / 1000)),
        };
      }
      return { allowed: true };
    } catch (error) {
      logger.error(`Upstash live rate limit failed for ${kind}`, error);
    }
  }

  return checkMemoryRateLimit(kind, identifier);
}
