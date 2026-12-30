/**
 * Menu configuration. GET /menu returned active entries only, so an item an
 * admin deactivated on the Permissions page vanished from that page and
 * could never be turned back on. Rows were camelCase (groupeOrdre) while
 * the page reads groupe_ordre.
 */
import { describe, it, expect, beforeEach, jest } from '@jest/globals';
import jwt from 'jsonwebtoken';

const item = { id: 4, groupe: 'Clinique', groupeOrdre: 1, module: 'lits', parentModule: null, label: 'Lits', icon: 'bi-hospital', path: '/app/lits', ordre: 2, actif: false };
const mockFindMany = jest.fn<(args: { where?: Record<string, unknown> }) => Promise<unknown[]>>(async () => [item]);

jest.unstable_mockModule('../config/db.js', () => {
  const prisma = {
    menuConfig: { findMany: mockFindMany },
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




function token(role: string): string {
  return jwt.sign({ id: 1, username: role, role }, JWT_SECRET,
    { algorithm: 'HS256', expiresIn: '8h', issuer: 'hospital-erp', audience: 'hospital-erp-frontend' });
}
const get = (url: string, role: string) => request(app).get(url).set('Authorization', `Bearer ${token(role)}`);

describe('GET /api/habilitations/menu', () => {
  beforeEach(() => {
    mockIsTokenBlacklisted.mockResolvedValue(false);
    mockIsSessionExpired.mockResolvedValue(false);
    mockRecordActivity.mockResolvedValue();
    mockFindMany.mockClear();
  });

  it('an admin asking for all entries also gets the inactive ones', async () => {
    const res = await get('/api/habilitations/menu?all=1', 'admin');
    expect(res.status).toBe(200);
    expect(mockFindMany.mock.calls[0][0].where ?? {}).not.toHaveProperty('actif');
  });

  it('everyone else still gets active entries only', async () => {
    await get('/api/habilitations/menu?all=1', 'reception');
    expect(mockFindMany.mock.calls[0][0].where).toMatchObject({ actif: true });
  });

  it('sends groupe_ordre in snake_case', async () => {
    const res = await get('/api/habilitations/menu', 'admin');
    expect(res.body[0]).toMatchObject({ groupe_ordre: 1, parent_module: null });
  });
});
