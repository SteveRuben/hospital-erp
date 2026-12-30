/**
 * Session Management Service
 * - JWT token blacklist (revocation)
 * - Server-side session timeout tracking
 * - Uses Redis when REDIS_URL is configured and reachable, otherwise the
 *   in-memory Maps (also used as a fallback during Redis outages)
 */

import RedisLib from 'ioredis';
import { prisma } from '../config/db.js';
// CJS/ESM interop fallback: some bundlers wrap the default export
const Redis = (RedisLib as any).default || RedisLib;

// Session inactivity timeout. The DB setting `session_timeout_minutes`
// (seeded at 30, editable in /app/parametres-generaux) is the source of
// truth. We cache it for 60 s so the lookup doesn't hit Postgres on every
// authenticated request — admins editing the value see it apply within a
// minute. If Prisma is unavailable (tests, boot races) we fall back to
// the historical default of 30 min.
const DEFAULT_TIMEOUT_MS = 30 * 60 * 1000;
const CACHE_TTL_MS = 60 * 1000;
let cachedTimeoutMs = DEFAULT_TIMEOUT_MS;
let cacheExpiresAt = 0;

export async function getSessionTimeoutMs(): Promise<number> {
  const now = Date.now();
  if (now < cacheExpiresAt) return cachedTimeoutMs;
  try {
    const row = await prisma.setting.findUnique({
      where: { cle: 'session_timeout_minutes' },
      select: { valeur: true },
    });
    const mins = Number(row?.valeur);
    cachedTimeoutMs = Number.isFinite(mins) && mins > 0 ? mins * 60 * 1000 : DEFAULT_TIMEOUT_MS;
  } catch {
    cachedTimeoutMs = DEFAULT_TIMEOUT_MS;
  }
  cacheExpiresAt = now + CACHE_TTL_MS;
  return cachedTimeoutMs;
}

// Invalidate the cache immediately — call after an admin edits the
// setting so the next request picks up the new value without waiting
// for the TTL to lapse.
export function invalidateSessionTimeoutCache(): void {
  cacheExpiresAt = 0;
}

// Redis client. The client is kept for the whole process lifetime and
// ioredis reconnects on its own; `redisReady` tracks whether it can serve
// commands right now. While it is not ready (not configured, still
// connecting, or temporarily down) every call uses the in-memory store, so
// a Redis outage degrades to single-instance behaviour instead of hanging
// or failing authenticated requests.
let redis: any = null;
let redisReady = false;
let redisLastError: string | null = null;

if (process.env.REDIS_URL) {
  try {
    redis = new (Redis as any)(process.env.REDIS_URL, {
      // Railway private networking (redis.railway.internal) resolves to IPv6
      // only; family 0 lets the resolver pick IPv4 or IPv6.
      family: 0,
      lazyConnect: true,
      connectTimeout: 5000,
      // Never let a session lookup stall a request for long: fail fast and
      // fall back to memory while ioredis reconnects in the background.
      commandTimeout: 1000,
      maxRetriesPerRequest: 1,
      enableOfflineQueue: false,
      retryStrategy: (times: number) => Math.min(times * 200, 5000),
    });
    redis.on('ready', () => {
      redisReady = true;
      redisLastError = null;
      console.log('[SESSION] Redis ready — sessions and token revocations survive restarts');
    });
    redis.on('error', (err: Error) => {
      redisLastError = err.message;
    });
    redis.on('close', () => {
      if (redisReady) console.warn('[SESSION] Redis connection lost — using in-memory store until it reconnects');
      redisReady = false;
    });
    redis.connect().catch((err: Error) => {
      redisLastError = err.message;
      console.warn('[SESSION] Redis connection failed, using in-memory store meanwhile:', err.message);
    });
  } catch (err) {
    redis = null;
    redisLastError = (err as Error).message;
  }
} else {
  console.log('[SESSION] No REDIS_URL — using in-memory session store (single instance only)');
}

/** Redis is configured and currently able to serve commands. */
function useRedis(): boolean {
  return redis !== null && redisReady;
}

export type SessionStoreStatus = {
  store: 'redis' | 'memory';
  redisConfigured: boolean;
  /** Configured but not currently usable — requests run on the in-memory fallback. */
  degraded: boolean;
  lastError: string | null;
};

export function getSessionStoreStatus(): SessionStoreStatus {
  const configured = redis !== null;
  return {
    store: useRedis() ? 'redis' : 'memory',
    redisConfigured: configured,
    degraded: configured && !redisReady,
    lastError: redisLastError,
  };
}

// In-memory stores: the only store without Redis, and the fallback while
// Redis is unavailable. Revocations are always written here as well, so a
// token revoked during a Redis blip is still rejected by this instance.
const memBlacklist = new Map<string, number>();
const memSessions = new Map<number, number>();
// userId → epoch second: tokens issued before it are dead (see invalidateUserSessions).
const memRevokedBefore = new Map<number, number>();
// Longest a token can live (auth.ts verifies with maxAge 24h), plus margin.
const REVOCATION_TTL_SEC = 25 * 60 * 60;

async function revokedBefore(userId: number): Promise<number | undefined> {
  let sec = memRevokedBefore.get(userId);
  if (useRedis()) {
    const v = await redis.get(`revoked:${userId}`).catch(() => null);
    if (v) sec = Math.max(sec ?? 0, parseInt(v, 10));
  }
  return sec;
}

// Cleanup for in-memory store. Use a fixed 12-hour bound rather than
// the configured timeout because this is only housekeeping for the
// in-memory fallback; sessions older than half a day are inert noise.
const MEM_GC_MAX_AGE_MS = 12 * 60 * 60 * 1000;
setInterval(() => {
  const now = Date.now();
  for (const [token, expiry] of memBlacklist) {
    if (expiry < now) memBlacklist.delete(token);
  }
  for (const [userId, lastActivity] of memSessions) {
    if (now - lastActivity > MEM_GC_MAX_AGE_MS) memSessions.delete(userId);
  }
}, 10 * 60 * 1000).unref();

/**
 * Blacklist a token (e.g., on logout or password change)
 */
export async function blacklistToken(token: string, expiresInMs: number): Promise<void> {
  memBlacklist.set(token, Date.now() + expiresInMs);
  if (useRedis()) {
    const ttlSec = Math.ceil(expiresInMs / 1000);
    await redis.set(`bl:${token}`, '1', 'EX', ttlSec).catch(() => {});
  }
}

function isMemBlacklisted(token: string): boolean {
  const expiry = memBlacklist.get(token);
  if (!expiry) return false;
  if (expiry < Date.now()) { memBlacklist.delete(token); return false; }
  return true;
}

/**
 * Check if a token is blacklisted
 */
export async function isTokenBlacklisted(token: string): Promise<boolean> {
  if (isMemBlacklisted(token)) return true;
  if (useRedis()) {
    const val = await redis.get(`bl:${token}`).catch(() => null);
    return val !== null;
  }
  return false;
}

/**
 * Record user activity (call on each authenticated request)
 */
export async function recordActivity(userId: number): Promise<void> {
  memSessions.set(userId, Date.now());
  if (useRedis()) {
    const ttlSec = Math.floor((await getSessionTimeoutMs()) / 1000) * 2;
    await redis.set(`sess:${userId}`, String(Date.now()), 'EX', ttlSec).catch(() => {});
  }
}

/**
 * Check if session has timed out (server-side)
 */
export async function isSessionExpired(userId: number, issuedAtSec?: number): Promise<boolean> {
  // A token issued before the user's sessions were ended is over, whatever
  // its activity. Same-second tokens survive, so the fresh token handed back
  // by change-password right after the revocation keeps working.
  if (issuedAtSec !== undefined) {
    const cutoff = await revokedBefore(userId);
    if (cutoff !== undefined && issuedAtSec < cutoff) return true;
  }
  const timeoutMs = await getSessionTimeoutMs();
  let lastActivity: number | undefined;
  if (useRedis()) {
    const val = await redis.get(`sess:${userId}`).catch(() => undefined);
    // undefined = Redis errored: fall through to the in-memory record.
    if (val === null) return false; // First request
    if (val !== undefined) lastActivity = parseInt(val, 10);
  }
  if (lastActivity === undefined) lastActivity = memSessions.get(userId);
  if (!lastActivity) return false;
  return (Date.now() - lastActivity) > timeoutMs;
}

/**
 * Invalidate all sessions for a user (e.g., password change)
 */
/**
 * End every session of a user: all tokens issued before now stop working.
 * (This used to delete the activity record only, which the check reads as
 * "first request", so existing tokens went on working until they expired.)
 * Kept in Redis when configured; in-memory only otherwise, which a restart clears.
 */
export async function invalidateUserSessions(userId: number): Promise<void> {
  const nowSec = Math.floor(Date.now() / 1000);
  memRevokedBefore.set(userId, nowSec);
  memSessions.delete(userId);
  if (useRedis()) {
    await redis.set(`revoked:${userId}`, String(nowSec), 'EX', REVOCATION_TTL_SEC).catch(() => {});
    await redis.del(`sess:${userId}`).catch(() => {});
  }
  // Open live connections (chat, notifications) were signed in before the
  // cut-off: close them. Imported lazily, realtime.ts imports this module.
  try {
    const { disconnectUser } = await import('./realtime.js');
    disconnectUser(userId);
  } catch (err) {
    console.error('[SESSION] could not close live connections:', (err as Error).message);
  }
}

export default {
  blacklistToken,
  isTokenBlacklisted,
  recordActivity,
  isSessionExpired,
  invalidateUserSessions,
};
