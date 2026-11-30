import type { Context, MiddlewareHandler } from 'hono';

export interface RateLimitTierConfig {
  aiPer5m: number;
  imagePer5m: number;
  imagePer24h: number | null;
}

export const LIMITS = {
  anonymous: {
    aiPer5m: 10,
    imagePer5m: 12,
    imagePer24h: 30,
  },
  signedIn: {
    aiPer5m: 30,
    imagePer5m: 45,
    imagePer24h: 300,
  },
  perIp: {
    aiPer5m: 60,
    imagePer5m: 90,
    imagePer24h: null,
  },
} as const;

const WINDOW_5M_MS = 5 * 60 * 1000;
const WINDOW_24H_MS = 24 * 60 * 60 * 1000;
const MAX_BUCKETS = 2000;

interface SlidingWindowBucket {
  timestamps: number[];
  lastSeen: number;
}

export interface RateLimitCheckResult {
  allowed: boolean;
  retryAfterSec: number;
}

export interface SlidingWindowStore {
  check(key: string, maxRequests: number): RateLimitCheckResult;
  size(): number;
}

export function createSlidingWindowStore(
  windowMs: number,
  now: () => number = () => Date.now(),
  maxBuckets: number = MAX_BUCKETS,
): SlidingWindowStore {
  const buckets = new Map<string, SlidingWindowBucket>();

  function pruneOldestIfFull(currentTime: number) {
    if (buckets.size < maxBuckets) return;
    for (const [k, bucket] of buckets) {
      if (currentTime - bucket.lastSeen > windowMs) {
        buckets.delete(k);
      }
    }
    while (buckets.size >= maxBuckets) {
      const oldestKey = buckets.keys().next().value;
      if (oldestKey === undefined) break;
      buckets.delete(oldestKey);
    }
  }

  return {
    check(key: string, maxRequests: number): RateLimitCheckResult {
      const currentTime = now();
      const cutoff = currentTime - windowMs;
      let bucket = buckets.get(key);

      if (!bucket) {
        pruneOldestIfFull(currentTime);
        bucket = { timestamps: [], lastSeen: currentTime };
        buckets.set(key, bucket);
      } else {
        buckets.delete(key);
        buckets.set(key, bucket);
      }

      bucket.timestamps = bucket.timestamps.filter((ts) => ts > cutoff);
      bucket.lastSeen = currentTime;

      if (bucket.timestamps.length >= maxRequests) {
        const oldest = bucket.timestamps[0] ?? currentTime;
        const retryAfterSec = Math.max(1, Math.ceil((oldest + windowMs - currentTime) / 1000));
        return { allowed: false, retryAfterSec };
      }

      bucket.timestamps.push(currentTime);
      return { allowed: true, retryAfterSec: 0 };
    },
    size: () => buckets.size,
  };
}

export function getWorkerIpKey(c: Context): string {
  const cfIp = c.req.header('cf-connecting-ip')?.trim();
  if (cfIp) return cfIp;
  const xff = c.req.header('x-forwarded-for')?.split(',')[0]?.trim();
  if (xff) return xff;
  return 'unknown';
}

export interface WorkerAuthInfo {
  uid: string;
  email: string;
  name?: string;
  isAnonymous: boolean;
}

export function createTieredWorkerRateLimiters(now: () => number = () => Date.now()) {
  const aiUid5m = createSlidingWindowStore(WINDOW_5M_MS, now);
  const aiIp5m = createSlidingWindowStore(WINDOW_5M_MS, now);
  const imageUid5m = createSlidingWindowStore(WINDOW_5M_MS, now);
  const imageUid24h = createSlidingWindowStore(WINDOW_24H_MS, now);
  const imageIp5m = createSlidingWindowStore(WINDOW_5M_MS, now);

  const aiRateLimit: MiddlewareHandler = async (c, next) => {
    const auth = c.get('auth') as WorkerAuthInfo | undefined;
    const uid = auth?.uid;
    const isAnon = auth?.isAnonymous ?? true;
    const ipKey = getWorkerIpKey(c);

    if (uid) {
      const uidLimit = isAnon ? LIMITS.anonymous.aiPer5m : LIMITS.signedIn.aiPer5m;
      const uidCheck = aiUid5m.check(`uid:${uid}`, uidLimit);
      if (!uidCheck.allowed) {
        c.header('Retry-After', String(uidCheck.retryAfterSec));
        return c.json({ error: 'rate_limited', retryAfterSec: uidCheck.retryAfterSec }, 429);
      }
    }

    const ipCheck = aiIp5m.check(`ip:${ipKey}`, LIMITS.perIp.aiPer5m);
    if (!ipCheck.allowed) {
      c.header('Retry-After', String(ipCheck.retryAfterSec));
      return c.json({ error: 'rate_limited', retryAfterSec: ipCheck.retryAfterSec }, 429);
    }

    await next();
  };

  const imageRateLimit: MiddlewareHandler = async (c, next) => {
    const auth = c.get('auth') as WorkerAuthInfo | undefined;
    const uid = auth?.uid;
    const isAnon = auth?.isAnonymous ?? true;
    const ipKey = getWorkerIpKey(c);

    if (uid) {
      const uid5mLimit = isAnon ? LIMITS.anonymous.imagePer5m : LIMITS.signedIn.imagePer5m;
      const uid5mCheck = imageUid5m.check(`uid:${uid}`, uid5mLimit);
      if (!uid5mCheck.allowed) {
        c.header('Retry-After', String(uid5mCheck.retryAfterSec));
        return c.json({ error: 'rate_limited', retryAfterSec: uid5mCheck.retryAfterSec }, 429);
      }

      const uid24hLimit = isAnon ? LIMITS.anonymous.imagePer24h : LIMITS.signedIn.imagePer24h;
      const uid24hCheck = imageUid24h.check(`uid:${uid}`, uid24hLimit);
      if (!uid24hCheck.allowed) {
        c.header('Retry-After', String(uid24hCheck.retryAfterSec));
        return c.json({ error: 'rate_limited', retryAfterSec: uid24hCheck.retryAfterSec }, 429);
      }
    }

    const ipCheck = imageIp5m.check(`ip:${ipKey}`, LIMITS.perIp.imagePer5m);
    if (!ipCheck.allowed) {
      c.header('Retry-After', String(ipCheck.retryAfterSec));
      return c.json({ error: 'rate_limited', retryAfterSec: ipCheck.retryAfterSec }, 429);
    }

    await next();
  };

  return { aiRateLimit, imageRateLimit };
}
