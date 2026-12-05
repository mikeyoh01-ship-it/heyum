export interface RateLimitResult {
  allowed: boolean;
  remaining: number;
  retryAfterSec: number;
}

export interface RateLimiter {
  checkAndConsume(key: string, limit: number, windowMs: number): RateLimitResult;
  reset(key?: string): void;
}

export function createRateLimiter(): RateLimiter {
  const buckets = new Map<string, number[]>();

  return {
    checkAndConsume(key: string, limit: number, windowMs: number): RateLimitResult {
      const now = Date.now();
      const cutoff = now - windowMs;
      const existing = (buckets.get(key) ?? []).filter((ts) => ts > cutoff);

      if (existing.length >= limit) {
        const oldest = existing[0] ?? now;
        const retryAfterMs = Math.max(1_000, oldest + windowMs - now);
        buckets.set(key, existing);
        return {
          allowed: false,
          remaining: 0,
          retryAfterSec: Math.ceil(retryAfterMs / 1_000),
        };
      }

      existing.push(now);
      buckets.set(key, existing);
      return {
        allowed: true,
        remaining: Math.max(0, limit - existing.length),
        retryAfterSec: 0,
      };
    },
    reset(key?: string) {
      if (key) {
        buckets.delete(key);
      } else {
        buckets.clear();
      }
    },
  };
}

export const globalRateLimiter = createRateLimiter();
