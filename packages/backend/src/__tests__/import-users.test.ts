/**
 * User CSV import roles. The import's own role list predated infirmier and
 * chef_pole, so a nurse imported from CSV silently became a receptionist.
 * Unknown roles (and super_admin) were also silently turned into reception;
 * they are now reported as line errors.
 */
import { describe, it, expect, beforeEach, jest } from '@jest/globals';
import jwt from 'jsonwebtoken';

const mockCreate = jest.fn<(args: { data: { username: string; role: string } }) => Promise<unknown>>(async (a) => ({ id: 1, ...a.data }));

jest.unstable_mockModule('../config/db.js', () => {
  const prisma = {
    user: { findUnique: jest.fn(async () => null), create: mockCreate },
    setting: { findMany: jest.fn(async () => []) },
    auditLog: { create: jest.fn() },
    $queryRaw: jest.fn(async () => []),
  };
  return { prisma, query: jest.fn(), pool: {}, getClient: jest.fn(), default: { prisma } };
});

const mockIsTokenBlacklisted    = jest.fn<(t: string) => Promise<boolean>>();
const mockRecordActivity        = jest.fn<(id: number) => Promise<void>>();
const mockIsSessionExpired      = jest.fn<(id: number) => Promise<boolean>>();
jest.unstable_mockModule('../services/session.js', () => ({
  isTokenBlacklisted: mockIsTokenBlacklisted,
  recordActivity: mockRecordActivity,
  isSessionExpired: mockIsSessionExpired,
  blacklistToken: jest.fn(async () => {}),
  invalidateUserSessions: jest.fn(async () => {}),
  getSessionTimeoutMs: jest.fn(async () => 30 * 60 * 1000),
  getSessionStoreStatus: () => ({ store: 'memory', redisConfigured: false, degraded: false, lastError: null }),
  invalidateSessionTimeoutCache: jest.fn(),
  default: {},
}));

jest.unstable_mockModule('../services/audit.js', () => ({
  logAudit: jest.fn(async () => {}),
  auditCreate: jest.fn(async () => {}),
  auditUpdate: jest.fn(async () => {}),
  auditDelete: jest.fn(async () => {}),
  default: {},
}));

// reference id generator — return a stable test value
jest.unstable_mockModule('../services/reference.js', () => ({
  generatePatientReferenceId: jest.fn(async () => 'TEST-PAT-0001'),
  generateReference: jest.fn(async () => 'TEST-0001'),
  invalidateCache: jest.fn(),
  default: {},
}));

const JWT_SECRET = 'test-secret-do-not-use-in-production-xxxxxxxxxxxxxxxx';
process.env.JWT_SECRET = JWT_SECRET;
process.env.NODE_ENV = 'test';

const { default: app } = await import('../app.js');
const { default: request } = await import('supertest');

function adminToken(): string {
  return jwt.sign(
    { id: 1, username: 'admin', role: 'admin' },
    JWT_SECRET,
    { algorithm: 'HS256', expiresIn: '8h', issuer: 'hospital-erp', audience: 'hospital-erp-frontend' },
  );
}




const auth = () => ({ Authorization: `Bearer ${adminToken()}` });
const upload = (csv: string) => request(app).post('/api/import/users').set(auth()).attach('file', Buffer.from(csv), { filename: 'u.csv', contentType: 'text/csv' });
const roleOf = (username: string) => mockCreate.mock.calls.map(c => c[0].data).find(d => d.username === username)?.role;

describe('user import roles', () => {
  beforeEach(() => {
    mockIsTokenBlacklisted.mockResolvedValue(false);
    mockIsSessionExpired.mockResolvedValue(false);
    mockRecordActivity.mockResolvedValue();
    mockCreate.mockClear();
  });

  it('keeps the nurse and department-head roles', async () => {
    const res = await upload('username;role;nom\nawa_n;infirmier;Ngo\npaul_c;chef_pole;Eto');
    expect(res.status).toBe(200);
    expect(roleOf('awa_n')).toBe('infirmier');
    expect(roleOf('paul_c')).toBe('chef_pole');
  });

  it('a blank role still defaults to reception', async () => {
    await upload('username;role;nom\nmarie_r;;Bella');
    expect(roleOf('marie_r')).toBe('reception');
  });

  it('an unknown role or super_admin is a line error, not a receptionist', async () => {
    const res = await upload('username;role;nom\nx_typo;medcin;A\ny_root;super_admin;B');
    expect(mockCreate).not.toHaveBeenCalled();
    expect(res.body.imported).toBe(0);
    expect(res.body.errors).toHaveLength(2);
  });
});
