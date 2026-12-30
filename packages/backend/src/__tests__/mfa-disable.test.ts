/**
 * Turning two-factor sign-in off (OWASP A01/A07). Before this an admin could
 * turn it off for any account, a super admin's or another facility's user
 * included, and anyone holding a session and the password could turn their
 * own off without a current code.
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

const as = (role: string, id: number, facilityId?: number) => ({ Authorization: `Bearer ${jwt.sign({ id, username: `u${id}`, role, facilityId }, JWT_SECRET, { algorithm: 'HS256', expiresIn: '1h', issuer: 'hospital-erp', audience: 'hospital-erp-frontend' })}` });
const users: Record<number, { role: string; facilityId: number | null }> = {
  1: { role: 'admin', facilityId: 1 },
  2: { role: 'super_admin', facilityId: null },
  3: { role: 'medecin', facilityId: 1 },
  4: { role: 'medecin', facilityId: 2 },
};
const disable = (headers: object, body: object) => request(app).post('/api/auth/mfa/disable').set(headers as Record<string, string>).send(body);

beforeEach(() => {
  for (const k of Object.keys(overrides)) delete overrides[k];
  for (const k of Object.keys(mfaState)) delete mfaState[Number(k)];
  mockDisable.mockClear();
  resetLoginLockouts();
  overrides['user.findUnique'] = async (args: unknown) => {
    const id = (args as { where: { id: number } }).where.id;
    return users[id] ? { ...users[id], id, password: '$argon2id$stored' } : null;
  };
});

describe('an admin turning off someone else\'s two-factor', () => {
  it('is refused for a super admin\'s account', async () => {
    mfaState[2] = true;
    expect((await disable(as('admin', 1, 1), { user_id: 2, password: 'Right1!pw' })).status).toBe(403);
    expect(mockDisable).not.toHaveBeenCalled();
  });
  it('is refused for a user of another facility', async () => {
    mfaState[4] = true;
    expect((await disable(as('admin', 1, 1), { user_id: 4, password: 'Right1!pw' })).status).toBe(403);
    expect(mockDisable).not.toHaveBeenCalled();
  });
  it('works for a user of the admin\'s own facility', async () => {
    mfaState[3] = true;
    expect((await disable(as('admin', 1, 1), { user_id: 3, password: 'Right1!pw' })).status).toBe(200);
    expect(mockDisable).toHaveBeenCalledWith(3);
  });
  it('works for a super admin on any account', async () => {
    mfaState[4] = true;
    expect((await disable(as('super_admin', 2), { user_id: 4, password: 'Right1!pw' })).status).toBe(200);
    expect(mockDisable).toHaveBeenCalledWith(4);
  });
  it('a doctor naming another user only acts on their own account', async () => {
    mfaState[3] = true;
    await disable(as('medecin', 3, 1), { user_id: 4, password: 'Right1!pw', mfa_token: '123456' });
    expect(mockDisable).not.toHaveBeenCalledWith(4);
  });
});

describe('turning off your own two-factor', () => {
  it('needs a current code, not just the password', async () => {
    mfaState[3] = true;
    expect((await disable(as('medecin', 3, 1), { password: 'Right1!pw' })).status).toBe(400);
    expect((await disable(as('medecin', 3, 1), { password: 'Right1!pw', mfa_token: '000000' })).status).toBe(401);
    expect(mockDisable).not.toHaveBeenCalled();
    expect((await disable(as('medecin', 3, 1), { password: 'Right1!pw', mfa_token: '123456' })).status).toBe(200);
    expect(mockDisable).toHaveBeenCalledWith(3);
  });
  it('still needs the password', async () => {
    mfaState[3] = true;
    expect((await disable(as('medecin', 3, 1), { password: 'wrong', mfa_token: '123456' })).status).toBe(401);
  });
});

describe('guessing the password or code is limited', () => {
  it('turning off: 10 wrong passwords or codes lock the action, even with the right ones', async () => {
    mfaState[3] = true;
    for (let i = 0; i < 5; i++) expect((await disable(as('medecin', 3, 1), { password: 'wrong', mfa_token: '123456' })).status).toBe(401);
    for (let i = 0; i < 5; i++) expect((await disable(as('medecin', 3, 1), { password: 'Right1!pw', mfa_token: '000000' })).status).toBe(401);
    const res = await disable(as('medecin', 3, 1), { password: 'Right1!pw', mfa_token: '123456' });
    expect(res.status).toBe(429);
    expect(res.body.code).toBe('MFA_LOCKED');
    expect(mockDisable).not.toHaveBeenCalled();
  });

  it('confirming setup: 10 wrong codes lock confirmation', async () => {
    mfaState[3] = true;
    const verify = (token: string) => request(app).post('/api/auth/mfa/verify').set(as('medecin', 3, 1)).send({ token });
    for (let i = 0; i < 10; i++) expect((await verify('000000')).status).toBe(401);
    expect((await verify('123456')).status).toBe(429);
  });

  it('a correct attempt resets the count', async () => {
    mfaState[3] = true;
    for (let i = 0; i < 9; i++) await disable(as('medecin', 3, 1), { password: 'wrong' });
    expect((await disable(as('medecin', 3, 1), { password: 'Right1!pw', mfa_token: '123456' })).status).toBe(200);
    expect((await disable(as('medecin', 3, 1), { password: 'wrong' })).status).toBe(401);
  });
});
