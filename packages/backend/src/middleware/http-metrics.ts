/**
 * HTTP metrics — lightweight, in-process production monitoring (Bet A).
 *
 * - Logs one structured line per 5xx response: `[HTTP5XX] {json}` so Railway
 *   log search (or any log drain) can filter and count them.
 * - Logs requests slower than SLOW_REQUEST_MS as `[HTTPSLOW] {json}`.
 * - Keeps per-minute buckets for the last 24 h (requests, 5xx, per-route
 *   5xx counts) exposed through getHttpMetrics() for the admin metrics
 *   endpoint.
 *
 * Counters reset on restart; `processStartedAt` is reported alongside so a
 * reset is visible, and unexpected restarts are themselves a signal.
 * Paths are normalised (numeric ids → :id) and query strings dropped so no
 * patient identifier ends up in logs or metrics.
 */

import { Request, Response, NextFunction } from 'express';

const BUCKET_MS = 60 * 1000;
const WINDOW_BUCKETS = 24 * 60; // 24 h of one-minute buckets
const SLOW_REQUEST_MS = 3000;

type Bucket = { minute: number; requests: number; errors5xx: number; byRoute: Map<string, number> };

const buckets: Bucket[] = [];
export const processStartedAt = new Date();

function currentBucket(now: number): Bucket {
  const minute = Math.floor(now / BUCKET_MS);
  const last = buckets[buckets.length - 1];
  if (last && last.minute === minute) return last;
  const b: Bucket = { minute, requests: 0, errors5xx: 0, byRoute: new Map() };
  buckets.push(b);
  const oldest = minute - WINDOW_BUCKETS;
  while (buckets.length && buckets[0].minute <= oldest) buckets.shift();
  return b;
}

/** `/api/patients/123/historique?x=1` → `/api/patients/:id/historique` */
export function normalizePath(url: string): string {
  return url
    .split('?')[0]
    .replace(/\/\d+(?=\/|$)/g, '/:id')
    .replace(/\/[0-9a-f]{8}-[0-9a-f-]{27,}(?=\/|$)/gi, '/:uuid');
}

export function httpMetrics(req: Request, res: Response, next: NextFunction): void {
  const started = Date.now();
  res.on('finish', () => {
    const path = req.originalUrl || req.url;
    // Static assets and the SPA shell are not part of the API signal.
    if (!path.startsWith('/api') && !path.startsWith('/fhir')) return;
    const now = Date.now();
    const ms = now - started;
    const route = `${req.method} ${normalizePath(path)}`;
    const b = currentBucket(now);
    b.requests++;
    if (res.statusCode >= 500) {
      b.errors5xx++;
      b.byRoute.set(route, (b.byRoute.get(route) || 0) + 1);
      console.error('[HTTP5XX]', JSON.stringify({ route, status: res.statusCode, ms }));
    } else if (ms > SLOW_REQUEST_MS) {
      console.warn('[HTTPSLOW]', JSON.stringify({ route, status: res.statusCode, ms }));
    }
  });
  next();
}

function summarize(sinceMinute: number) {
  let requests = 0;
  let errors5xx = 0;
  const byRoute = new Map<string, number>();
  for (const b of buckets) {
    if (b.minute < sinceMinute) continue;
    requests += b.requests;
    errors5xx += b.errors5xx;
    for (const [r, n] of b.byRoute) byRoute.set(r, (byRoute.get(r) || 0) + n);
  }
  const topErrorRoutes = [...byRoute.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 10)
    .map(([route, count]) => ({ route, count }));
  return {
    requests,
    errors5xx,
    errorRatePct: requests > 0 ? Math.round((errors5xx / requests) * 10000) / 100 : 0,
    topErrorRoutes,
  };
}

export function getHttpMetrics() {
  const nowMinute = Math.floor(Date.now() / BUCKET_MS);
  return {
    processStartedAt: processStartedAt.toISOString(),
    uptimeSeconds: Math.round(process.uptime()),
    last1h: summarize(nowMinute - 59),
    last24h: summarize(nowMinute - WINDOW_BUCKETS + 1),
  };
}

/** Test helper — clears all buckets. */
export function resetHttpMetrics(): void {
  buckets.length = 0;
}
