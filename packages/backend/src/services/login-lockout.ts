/**
 * Per-account login lockout (OWASP A07). The per-IP limiter in
 * middleware/security.ts does not stop a password-guessing run spread over
 * many addresses; this counts failures per username instead.
 *
 * 10 failures within 15 minutes lock the username for 15 minutes. Unknown
 * usernames are counted the same way so the lock does not reveal which
 * accounts exist. A successful login clears the counter.
 *
 * Kept in memory, like the rate limiters: one backend instance today. A
 * restart clears the counters.
 */

export const MAX_FAILURES = 10;
export const WINDOW_MS = 15 * 60 * 1000;
export const LOCK_MS = 15 * 60 * 1000;
const MAX_TRACKED = 50_000;

type Entry = { failures: number[]; lockedUntil: number };
const entries = new Map<string, Entry>();

const key = (username: string) => username.trim().toLowerCase();

/** Milliseconds left on the lock, or 0 when the account may try again. */
export function lockRemainingMs(username: string, now = Date.now()): number {
  const e = entries.get(key(username));
  if (!e) return 0;
  return e.lockedUntil > now ? e.lockedUntil - now : 0;
}

export function recordLoginFailure(username: string, now = Date.now()): void {
  const k = key(username);
  const e = entries.get(k) ?? { failures: [], lockedUntil: 0 };
  e.failures = e.failures.filter(t => now - t < WINDOW_MS);
  e.failures.push(now);
  if (e.failures.length >= MAX_FAILURES) {
    e.lockedUntil = now + LOCK_MS;
    e.failures = [];
  }
  entries.set(k, e);
  if (entries.size > MAX_TRACKED) prune(now);
}

export function clearLoginFailures(username: string): void {
  entries.delete(key(username));
}

function prune(now: number): void {
  for (const [k, e] of entries) {
    if (e.lockedUntil <= now && e.failures.every(t => now - t >= WINDOW_MS)) entries.delete(k);
  }
}

/** Test hook. */
export function resetLoginLockouts(): void {
  entries.clear();
}
