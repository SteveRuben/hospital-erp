/**
 * The staff session lives in an httpOnly cookie (OWASP A07/A05): page
 * scripts can no longer read the token, so an injected script cannot carry
 * the session away. Bearer tokens still work for non-browser clients, which
 * must ask for one explicitly. Cookie-authenticated writes need the
 * X-Requested-With header (a cross-site form cannot set it), on top of
 * SameSite=Strict.
 */
import { describe, it, expect, beforeEach, jest } from '@jest/globals';
import jwt from 'jsonwebtoken';

// Any prisma model/method: empty results by default, overridable per test.
const overrides: Record<string, (...a: unknown[]) => unknown> = {};
const calls: Record<string, unknown[][]> = {};
const fallback = (method: string): unknown => {
  if (method === 'findMany' || method === 'groupBy') return [];
  if (method === 'count') return 0;
  if (method === 'aggregate') return { _sum: {}, _count: { _all: 0 } };
  if (method.startsWith('find')) return null;
  return {};
};
const model = (name: string) => new Proxy({}, {
  get: (_t, method: string) => async (...a: unknown[]) => {
    (calls[`${name}.${method}`] ??= []).push(a);
    const o = overrides[`${name}.${method}`];
    return o ? o(...a) : fallback(method);
  },
});
const prismaProxy: Record<string, unknown> = new Proxy({}, {
  get: (_t, key: string) => {
    if (key === '$queryRaw' || key === '$executeRaw' || key === '$queryRawUnsafe') return async () => [];
    if (key === '$transaction') return async (fn: unknown) => (typeof fn === 'function' ? fn(prismaProxy) : Promise.all(fn as unknown[]));
    if (key === 'then') return undefined;
    return model(key);
  },
});
jest.unstable_mockModule('../config/db.js', () => ({ prisma: prismaProxy, query: jest.fn(async () => ({ rows: [] })), pool: {}, getClient: jest.fn(), default: { prisma: prismaProxy } }));

const mockInvalidate = jest.fn(async (_id: number) => {});
const mockIsTokenBlacklisted = jest.fn(async (_t: string) => false);
jest.unstable_mockModule('../services/session.js', () => ({
  isTokenBlacklisted: mockIsTokenBlacklisted,
  recordActivity: jest.fn(async () => {}),
  isSessionExpired: jest.fn(async () => false),
  blacklistToken: jest.fn(async () => {}),
  invalidateUserSessions: mockInvalidate,
  getSessionTimeoutMs: jest.fn(async () => 30 * 60 * 1000),
  getSessionStoreStatus: () => ({ store: 'memory', redisConfigured: false, degraded: false, lastError: null }),
  invalidateSessionTimeoutCache: jest.fn(),
  default: {},
}));
jest.unstable_mockModule('../services/audit.js', () => ({ logAudit: jest.fn(async () => {}), auditCreate: jest.fn(async () => {}), auditUpdate: jest.fn(async () => {}), auditDelete: jest.fn(async () => {}), default: {} }));
jest.unstable_mockModule('../services/reference.js', () => ({ generatePatientReferenceId: jest.fn(async () => 'T-1'), generateReference: jest.fn(async () => 'T-1'), invalidateCache: jest.fn(), default: {} }));


const mfaState: Record<number, boolean> = {};
const mockDisable = jest.fn(async (_id: number) => {});
const mfaMock = {
  isMfaEnabled: jest.fn(async (id: number) => !!mfaState[id]),
  getMfaSecret: jest.fn(async (id: number) => (mfaState[id] ? `secret-${id}` : null)),
  verifyToken: jest.fn((token: string, _secret: string) => token === '123456'),
  disableMfa: mockDisable,
  enableMfa: jest.fn(async () => {}),
  generateSecret: jest.fn(() => ({ secret: 's', otpauthUrl: 'u' })),
  generateQRCode: jest.fn(async () => 'qr'),
};
jest.unstable_mockModule('../services/mfa.js', () => ({ ...mfaMock, default: mfaMock }));
const mockVerify = jest.fn(async (_h: string, p: string) => p === 'Right1!pw');
jest.unstable_mockModule('argon2', () => ({ default: { verify: mockVerify, hash: jest.fn(async () => '$argon2id$x'), argon2id: 2 }, verify: mockVerify, hash: jest.fn(async () => '$argon2id$x'), argon2id: 2 }));

const JWT_SECRET = 'test-secret-do-not-use-in-production-xxxxxxxxxxxxxxxx';
process.env.JWT_SECRET = JWT_SECRET;
process.env.NODE_ENV = 'test';

const { default: app } = await import('../app.js');
const { default: request } = await import('supertest');
const { resetLoginLockouts } = await import('../services/login-lockout.js');
const { tokenFromCookieHeader, SESSION_COOKIE } = await import('../services/auth-cookie.js');

const bearer = (id = 3) => jwt.sign({ id, username: `u${id}`, role: 'medecin' }, JWT_SECRET, { algorithm: 'HS256', expiresIn: '1h', issuer: 'hospital-erp', audience: 'hospital-erp-frontend' });
const staff = { id: 3, username: 'doc', role: 'medecin', facilityId: null, nom: 'N', prenom: 'P', password: '$argon2id$stored', suspended: false, mfaEnabled: false, must_change_password: false };

beforeEach(() => {
  for (const k of Object.keys(overrides)) delete overrides[k];
  resetLoginLockouts();
  overrides['user.findUnique'] = async () => staff;
});

const login = (extra: Record<string, string> = {}) =>
  request(app).post('/api/auth/login').set(extra).send({ username: 'doc', password: 'Right1!pw' });
const sessionCookie = (res: { headers: Record<string, unknown> }) =>
  ((res.headers['set-cookie'] as string[] | undefined) ?? []).find(c => c.startsWith(`${SESSION_COOKIE}=`));

describe('signing in', () => {
  it('sets an httpOnly, SameSite=Strict session cookie and keeps the token out of the body', async () => {
    const res = await login();
    expect(res.status).toBe(200);
    const c = sessionCookie(res)!;
    expect(c).toBeDefined();
    expect(c).toMatch(/HttpOnly/i);
    expect(c).toMatch(/SameSite=Strict/i);
    expect(c).toMatch(/Path=\//);
    expect(res.body.token).toBeUndefined();
    expect(res.body.user.username).toBe('doc');
  });

  it('gives the token to a client that asks for bearer mode', async () => {
    const res = await login({ 'X-Auth-Mode': 'bearer' });
    expect(typeof res.body.token).toBe('string');
  });
});

describe('using the cookie', () => {
  it('authenticates reads', async () => {
    const c = sessionCookie(await login())!.split(';')[0];
    expect((await request(app).get('/api/auth/me').set('Cookie', c)).status).toBe(200);
  });

  it('refuses a write without X-Requested-With, accepts it with', async () => {
    const c = sessionCookie(await login())!.split(';')[0];
    const bad = await request(app).post('/api/auth/logout').set('Cookie', c);
    expect(bad.status).toBe(403);
    expect(bad.body.code).toBe('CSRF_HEADER_REQUIRED');
    const ok = await request(app).post('/api/auth/logout').set('Cookie', c).set('X-Requested-With', 'XMLHttpRequest');
    expect(ok.status).toBe(200);
    expect(sessionCookie(ok)).toMatch(/Expires=Thu, 01 Jan 1970|Max-Age=0/);
  });

  it('bearer writes need no extra header', async () => {
    expect((await request(app).post('/api/auth/logout').set('Authorization', `Bearer ${bearer()}`)).status).toBe(200);
  });
});

describe('moving an old stored token into the cookie', () => {
  it('POST /api/auth/session with a bearer token sets the cookie', async () => {
    const res = await request(app).post('/api/auth/session').set('Authorization', `Bearer ${bearer()}`);
    expect(res.status).toBe(200);
    expect(sessionCookie(res)).toBeDefined();
  });
});

describe('tokenFromCookieHeader', () => {
  it('reads the session cookie among others', () => {
    expect(tokenFromCookieHeader(`a=1; ${SESSION_COOKIE}=x.y.z; b=2`)).toBe('x.y.z');
    expect(tokenFromCookieHeader('a=1')).toBeUndefined();
    expect(tokenFromCookieHeader(undefined)).toBeUndefined();
  });
});

describe('stopping an impersonation', () => {
  // Regression: any user an admin had impersonated in the last 8 hours could
  // later call stop-impersonate from their own ordinary session and receive
  // an admin token.
  it('is refused from an ordinary session, even right after an impersonation', async () => {
    overrides['auditLog.findFirst'] = async () => ({ id: 1 });
    overrides['user.findFirst'] = async () => ({ id: 1, username: 'admin', role: 'admin', nom: 'A', prenom: 'B', facilityId: null });
    const res = await request(app).post('/api/auth/stop-impersonate').set('Authorization', `Bearer ${bearer(3)}`).send({ admin_id: 1 });
    expect(res.status).toBe(403);
    expect(res.body.token).toBeUndefined();
  });

  it('works from the impersonation session for the admin who started it', async () => {
    overrides['auditLog.findFirst'] = async () => ({ id: 1 });
    overrides['user.findFirst'] = async () => ({ id: 1, username: 'admin', role: 'admin', nom: 'A', prenom: 'B', facilityId: null });
    const imp = jwt.sign({ id: 3, username: 'u3', role: 'medecin', imp: 1 }, JWT_SECRET, { algorithm: 'HS256', expiresIn: '1h', issuer: 'hospital-erp', audience: 'hospital-erp-frontend' });
    const res = await request(app).post('/api/auth/stop-impersonate').set('Authorization', `Bearer ${imp}`).send({ admin_id: 1 });
    expect(res.status).toBe(200);
    const wrong = jwt.sign({ id: 3, username: 'u3', role: 'medecin', imp: 2 }, JWT_SECRET, { algorithm: 'HS256', expiresIn: '1h', issuer: 'hospital-erp', audience: 'hospital-erp-frontend' });
    expect((await request(app).post('/api/auth/stop-impersonate').set('Authorization', `Bearer ${wrong}`).send({ admin_id: 1 })).status).toBe(403);
  });
});
