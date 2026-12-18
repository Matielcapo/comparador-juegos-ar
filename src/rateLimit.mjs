/**
 * Lightweight in-memory sliding-window rate limiter per IP.
 * Default: 20 requests per 60 seconds.
 */
export function createRateLimiter({ maxRequests = 20, windowMs = 60 * 1000, maxKeys = 2000 } = {}) {
  const buckets = new Map();

  function pruneStale(now) {
    if (buckets.size <= maxKeys) return;
    for (const [key, timestamps] of buckets.entries()) {
      const fresh = timestamps.filter((t) => now - t < windowMs);
      if (fresh.length === 0) {
        buckets.delete(key);
      } else {
        buckets.set(key, fresh);
      }
    }
  }

  return {
    check(key, now = Date.now()) {
      const id = String(key || 'unknown');
      pruneStale(now);

      const prev = buckets.get(id) || [];
      const fresh = prev.filter((t) => now - t < windowMs);

      if (fresh.length >= maxRequests) {
        const oldest = fresh[0];
        const retryAfterMs = Math.max(1000, windowMs - (now - oldest));
        buckets.set(id, fresh);
        return {
          allowed: false,
          limit: maxRequests,
          remaining: 0,
          retryAfterSec: Math.ceil(retryAfterMs / 1000)
        };
      }

      fresh.push(now);
      buckets.set(id, fresh);
      return {
        allowed: true,
        limit: maxRequests,
        remaining: Math.max(0, maxRequests - fresh.length),
        retryAfterSec: 0
      };
    },

    reset() {
      buckets.clear();
    }
  };
}

export function getClientIp(req) {
  const xff = req?.headers?.['x-forwarded-for'];
  if (typeof xff === 'string' && xff.trim()) {
    return xff.split(',')[0].trim();
  }
  const realIp = req?.headers?.['x-real-ip'];
  if (typeof realIp === 'string' && realIp.trim()) {
    return realIp.trim();
  }
  return req?.socket?.remoteAddress || 'local';
}
