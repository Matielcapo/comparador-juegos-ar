/**
 * Zero-dependency Upstash Redis REST adapter for distributed caching and rate limiting
 * across Vercel serverless instances. Falls back cleanly to in-memory when env vars
 * (UPSTASH_REDIS_REST_URL / UPSTASH_REDIS_REST_TOKEN or KV_REST_API_*) are absent.
 */

const redisStats = {
  hits: 0,
  misses: 0,
  sets: 0,
  rateLimitChecks: 0,
  errors: 0
};

function getRedisConfig() {
  const url = (
    process.env.UPSTASH_REDIS_REST_URL ||
    process.env.KV_REST_API_URL ||
    ''
  )
    .trim()
    .replace(/\/+$/, '');
  const token = (
    process.env.UPSTASH_REDIS_REST_TOKEN ||
    process.env.KV_REST_API_TOKEN ||
    ''
  ).trim();
  if (!url || !token) return null;
  return { url, token };
}

export function isRedisConfigured() {
  return Boolean(getRedisConfig());
}

async function execRedisCommand(commandArgs, timeoutMs = 1500) {
  const cfg = getRedisConfig();
  if (!cfg) return null;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(cfg.url, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${cfg.token}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify(commandArgs),
      signal: controller.signal
    });
    if (!res.ok) {
      redisStats.errors += 1;
      return null;
    }
    const data = await res.json();
    return data?.result ?? null;
  } catch {
    redisStats.errors += 1;
    return null;
  } finally {
    clearTimeout(timer);
  }
}

async function execRedisPipeline(commands, timeoutMs = 1500) {
  const cfg = getRedisConfig();
  if (!cfg) return null;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(`${cfg.url}/pipeline`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${cfg.token}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify(commands),
      signal: controller.signal
    });
    if (!res.ok) {
      redisStats.errors += 1;
      return null;
    }
    const data = await res.json();
    return Array.isArray(data) ? data.map((item) => item?.result ?? null) : null;
  } catch {
    redisStats.errors += 1;
    return null;
  } finally {
    clearTimeout(timer);
  }
}

export async function redisGetJson(key) {
  if (!isRedisConfigured()) return undefined;
  const raw = await execRedisCommand(['GET', key]);
  if (raw === null || raw === undefined) {
    redisStats.misses += 1;
    return undefined;
  }
  try {
    const parsed = typeof raw === 'string' ? JSON.parse(raw) : raw;
    redisStats.hits += 1;
    return parsed;
  } catch {
    redisStats.misses += 1;
    return undefined;
  }
}

export async function redisSetJson(key, value, ttlSec = 180) {
  if (!isRedisConfigured()) return false;
  const serialized = JSON.stringify(value);
  const res = await execRedisCommand(['SET', key, serialized, 'EX', Math.max(1, Math.round(ttlSec))]);
  if (res !== null) {
    redisStats.sets += 1;
    return true;
  }
  return false;
}

/**
 * Distributed fixed-window rate limiter using Redis pipeline (INCR + EXPIRE NX + TTL).
 * Returns null if Redis is unavailable so caller can fall back to in-memory limiter.
 */
export async function redisRateLimitCheck(key, maxRequests = 20, windowSec = 60) {
  if (!isRedisConfigured()) return null;
  redisStats.rateLimitChecks += 1;
  const redisKey = `rl:${key}`;
  const results = await execRedisPipeline([
    ['INCR', redisKey],
    ['EXPIRE', redisKey, windowSec, 'NX'],
    ['TTL', redisKey]
  ]);
  if (!results || typeof results[0] !== 'number') {
    return null;
  }
  const count = results[0];
  const ttl = typeof results[2] === 'number' && results[2] > 0 ? results[2] : windowSec;
  if (count > maxRequests) {
    return {
      allowed: false,
      limit: maxRequests,
      remaining: 0,
      retryAfterSec: ttl,
      source: 'redis'
    };
  }
  return {
    allowed: true,
    limit: maxRequests,
    remaining: Math.max(0, maxRequests - count),
    retryAfterSec: 0,
    source: 'redis'
  };
}

export function getRedisStats() {
  return {
    configured: isRedisConfigured(),
    ...redisStats
  };
}
