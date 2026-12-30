/**
 * Ending a user's sessions (suspension, password reset, own password change,
 * role change, deletion) used to delete their last-activity record only, and
 * a missing record counts as a first request: every existing token kept
 * working until it expired (up to 24 h). Tokens issued before the revocation
 * must now be refused; a token issued afterwards (e.g. the fresh one
 * change-password hands back) must work.
 */
import { describe, it, expect, jest } from '@jest/globals';
import jwt from 'jsonwebtoken';

delete process.env.REDIS_URL;
const me = { id: 5, username: 'nurse', role: 'infirmier', nom: 'N', prenom: 'A', must_change_password: false, mfaEnabled: false, onboardingDismissedAt: null, mentionHandle: null, facilityId: null };
jest.unstable_mockModule('../config/db.js', () => {
  const prisma = {
    user: { findUnique: jest.fn(async () => me) },
    setting: { findMany: jest.fn(async () => []), findUnique: jest.fn(async () => null) },
    auditLog: { create: jest.fn() },
    $queryRaw: jest.fn(async () => []),
  };
  return { prisma, query: jest.fn(async () => ({ rows: [] })), pool: {}, getClient: jest.fn(), default: { prisma } };
});
const mockDisconnectUser = jest.fn((_id: number) => {});
jest.unstable_mockModule('../services/realtime.js', () => ({
  verifySocketToken: jest.fn(async () => null),
  attachRealtime: jest.fn(),
  emitToUser: jest.fn(),
  emitToChannel: jest.fn(),
  disconnectUser: mockDisconnectUser,
  default: {},
}));
jest.unstable_mockModule('../services/audit.js', () => ({ logAudit: jest.fn(async () => {}), auditCreate: jest.fn(), auditUpdate: jest.fn(), auditDelete: jest.fn(), default: {} }));

const JWT_SECRET = 'test-secret-do-not-use-in-production-xxxxxxxxxxxxxxxx';
process.env.JWT_SECRET = JWT_SECRET;
process.env.NODE_ENV = 'test';

const { default: app } = await import('../app.js');
const { default: request } = await import('supertest');
const { invalidateUserSessions } = await import('../services/session.js');

const sign = (iatOffsetSec: number, id = 5) => jwt.sign(
  { id, username: 'nurse', role: 'infirmier', iat: Math.floor(Date.now() / 1000) + iatOffsetSec },
  JWT_SECRET, { algorithm: 'HS256', expiresIn: '1h', issuer: 'hospital-erp', audience: 'hospital-erp-frontend' },
);
const getMe = (t: string) => request(app).get('/api/auth/me').set('Authorization', `Bearer ${t}`);

describe('ending a user\'s sessions', () => {
  it('refuses a token issued before, accepts one issued after', async () => {
    const old = sign(-60);
    expect((await getMe(old)).status).toBe(200);
    await invalidateUserSessions(5);
    expect((await getMe(old)).status).toBe(401);
    expect((await getMe(sign(0))).status).toBe(200);
  });
  it('leaves other users alone', async () => {
    await invalidateUserSessions(99);
    expect((await getMe(sign(-30, 6))).status).not.toBe(401);
  });
  it('closes the user\'s open live connections', async () => {
    mockDisconnectUser.mockClear();
    await invalidateUserSessions(8);
    expect(mockDisconnectUser).toHaveBeenCalledWith(8);
  });
});
