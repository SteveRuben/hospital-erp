/**
 * Reference lists. (1) Rows were camelCase (parentCode, parDefaut) while the
 * page reads snake_case: cities never showed under their country and the
 * "default" tag never appeared. (2) Every update wrote parentCode = null
 * unless the body resent it, so "set as default" on a city detached it from
 * its country.
 */
import { describe, it, expect, beforeEach, jest } from '@jest/globals';
import jwt from 'jsonwebtoken';

const city = { id: 9, categorie: 'ville', code: 'DLA', libelle: 'Douala', parentCode: 'CM', parDefaut: false, actif: true, ordre: 0, metadata: null };
const mockFindMany = jest.fn(async () => [city]);
const mockUpdate = jest.fn<(args: { data: Record<string, unknown> }) => Promise<unknown>>(async () => ({ ...city, parDefaut: true }));

jest.unstable_mockModule('../config/db.js', () => {
  const prisma = {
    referenceList: { findMany: mockFindMany, update: mockUpdate, updateMany: jest.fn(async () => ({ count: 0 })), count: jest.fn(async () => 5) },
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

describe('reference lists', () => {
  beforeEach(() => {
    mockIsTokenBlacklisted.mockResolvedValue(false);
    mockIsSessionExpired.mockResolvedValue(false);
    mockRecordActivity.mockResolvedValue();
    mockUpdate.mockClear();
  });

  it('list sends parent_code and par_defaut in snake_case', async () => {
    const res = await request(app).get('/api/reference-lists/ville?all=true').set(auth());
    expect(res.status).toBe(200);
    expect(res.body[0]).toMatchObject({ parent_code: 'CM', par_defaut: false });
  });

  it('setting a default keeps the parent', async () => {
    const res = await request(app).put('/api/reference-lists/ville/DLA').set(auth()).send({ par_defaut: true });
    expect(res.status).toBe(200);
    expect(mockUpdate.mock.calls[0][0].data).not.toHaveProperty('parentCode');
  });

  it('an explicit null parent still clears it', async () => {
    await request(app).put('/api/reference-lists/ville/DLA').set(auth()).send({ parent_code: null });
    expect(mockUpdate.mock.calls[0][0].data).toMatchObject({ parentCode: null });
  });
});
