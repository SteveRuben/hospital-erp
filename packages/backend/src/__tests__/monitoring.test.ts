/**
 * Monitoring + session-store resilience tests (Bet A).
 *
 * - http-metrics: path normalisation (no ids in logs), 5xx counting,
 *   non-API traffic ignored.
 * - session store with REDIS_URL pointing at an unreachable Redis: every
 *   call must keep working on the in-memory fallback and the status must
 *   report `degraded`, never hang or throw.
 */

import { describe, it, expect, beforeAll, afterAll, jest } from '@jest/globals';
import { EventEmitter } from 'events';

describe('http-metrics', () => {
  let m: typeof import('../middleware/http-metrics.js');

  beforeAll(async () => {
    m = await import('../middleware/http-metrics.js');
  });

  it('normalises numeric ids and uuids, drops the query string', () => {
    expect(m.normalizePath('/api/patients/123/historique?limit=5')).toBe('/api/patients/:id/historique');
    expect(m.normalizePath('/api/patients/42')).toBe('/api/patients/:id');
    expect(m.normalizePath('/api/files/0f8fad5b-d9cb-469f-a165-70867728950e')).toBe('/api/files/:uuid');
  });

  function fakeRequest(url: string, status: number) {
    const res = new EventEmitter() as any;
    res.statusCode = status;
    const req = { originalUrl: url, url, method: 'GET' } as any;
    m.httpMetrics(req, res, () => {});
    res.emit('finish');
  }

  it('counts API requests and 5xx per route, ignores static traffic', () => {
    m.resetHttpMetrics();
    const errSpy = jest.spyOn(console, 'error').mockImplementation(() => {});
    fakeRequest('/api/patients/1', 200);
    fakeRequest('/api/patients/2', 500);
    fakeRequest('/api/patients/3', 502);
    fakeRequest('/assets/index.js', 500);
    const snap = m.getHttpMetrics();
    expect(snap.last1h.requests).toBe(3);
    expect(snap.last1h.errors5xx).toBe(2);
    expect(snap.last1h.errorRatePct).toBeCloseTo(66.67, 1);
    expect(snap.last1h.topErrorRoutes).toEqual([{ route: 'GET /api/patients/:id', count: 2 }]);
    // Structured log line, without the raw patient id.
    expect(errSpy).toHaveBeenCalledWith('[HTTP5XX]', expect.stringContaining('/api/patients/:id'));
    expect(JSON.stringify(errSpy.mock.calls)).not.toContain('/api/patients/2');
    errSpy.mockRestore();
  });
});

describe('db pool — idle connection errors do not kill the process', () => {
  it('the legacy pool has an error listener and survives an idle-client error', async () => {
    const { pool } = await import('../config/db.js');
    expect(pool.listenerCount('error')).toBeGreaterThan(0);
    const errSpy = jest.spyOn(console, 'error').mockImplementation(() => {});
    // Without a listener, EventEmitter.emit('error') throws (→ uncaughtException → exit).
    expect(() => pool.emit('error', new Error('terminating connection due to administrator command'), {} as any)).not.toThrow();
    expect(errSpy).toHaveBeenCalledWith(expect.stringContaining('[DB] idle connection error'), expect.any(String));
    errSpy.mockRestore();
    await pool.end();
  });
});

describe('session store — Redis configured but unreachable', () => {
  let svc: typeof import('../services/session.js');
  const savedUrl = process.env.REDIS_URL;

  beforeAll(async () => {
    jest.spyOn(console, 'warn').mockImplementation(() => {});
    jest.spyOn(console, 'log').mockImplementation(() => {});
    // Port 1 on localhost: connection refused immediately.
    process.env.REDIS_URL = 'redis://127.0.0.1:1';
    jest.resetModules();
    svc = await import('../services/session.js');
  });

  afterAll(() => {
    if (savedUrl === undefined) delete process.env.REDIS_URL;
    else process.env.REDIS_URL = savedUrl;
    jest.restoreAllMocks();
  });

  it('reports a degraded in-memory store', () => {
    const s = svc.getSessionStoreStatus();
    expect(s.redisConfigured).toBe(true);
    expect(s.store).toBe('memory');
    expect(s.degraded).toBe(true);
  });

  it('still enforces token revocation on the in-memory fallback', async () => {
    const token = 'tok-' + Math.random();
    await svc.blacklistToken(token, 60_000);
    expect(await svc.isTokenBlacklisted(token)).toBe(true);
    expect(await svc.isTokenBlacklisted('other-' + Math.random())).toBe(false);
  });

  it('still tracks inactivity on the in-memory fallback', async () => {
    const uid = 900001;
    await svc.recordActivity(uid);
    expect(await svc.isSessionExpired(uid)).toBe(false);
    const realNow = Date.now;
    Date.now = () => realNow() + 31 * 60 * 1000;
    try {
      expect(await svc.isSessionExpired(uid)).toBe(true);
    } finally {
      Date.now = realNow;
    }
  });
});
