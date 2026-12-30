/**
 * User administration must not let a facility admin reach tenant level.
 * Before: an admin could create a super_admin, promote anyone (themselves
 * included) to super_admin, or reset the password of / impersonate / suspend
 * / delete / edit a super_admin account — impersonation hands back a
 * super_admin token directly.
 */
import { describe, it, expect, beforeEach, jest } from '@jest/globals';
import jwt from 'jsonwebtoken';

type U = { id: number; username: string; role: string; nom: string; prenom: string; facilityId: number | null; suspended: boolean };
const USERS: Record<number, U> = {
  50: { id: 50, username: 'tenant_root', role: 'super_admin', nom: 'Root', prenom: 'T', facilityId: null, suspended: false },
  60: { id: 60, username: 'accueil1', role: 'reception', nom: 'Ngo', prenom: 'Awa', facilityId: 1, suspended: false },
};
const mockFindUnique = jest.fn(async (args: { where: { id: number } }) => USERS[args.where.id] ?? null);
const mockCreate = jest.fn(async (args: { data: { username: string; role: string } }) => ({ id: 70, username: args.data.username, role: args.data.role, nom: null, prenom: null }));
const mockUpdate = jest.fn(async (args: { where: { id: number } }) => ({ ...USERS[args.where.id] }));
const mockDelete = jest.fn(async (args: { where: { id: number } }) => ({ id: args.where.id, username: USERS[args.where.id]?.username }));

jest.unstable_mockModule('../config/db.js', () => {
  const prisma = {
    user: { findUnique: mockFindUnique, findFirst: jest.fn(async () => null), create: mockCreate, update: mockUpdate, delete: mockDelete, findMany: jest.fn(async () => []) },
    setting: { findMany: jest.fn(async () => []) },
    auditLog: { create: jest.fn(), findFirst: jest.fn(async () => null) },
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




function token(role: string, id = 1): string {
  return jwt.sign({ id, username: role, role }, JWT_SECRET,
    { algorithm: 'HS256', expiresIn: '8h', issuer: 'hospital-erp', audience: 'hospital-erp-frontend' });
}
const as = (role: string) => ({ Authorization: `Bearer ${token(role)}` });
const STRONG = 'Zx9!kq#Lw2vP';

describe('user administration: no escalation to super_admin', () => {
  beforeEach(() => {
    mockIsTokenBlacklisted.mockResolvedValue(false);
    mockIsSessionExpired.mockResolvedValue(false);
    mockRecordActivity.mockResolvedValue();
    mockCreate.mockClear(); mockUpdate.mockClear(); mockDelete.mockClear();
  });

  it('an admin cannot create a super_admin', async () => {
    const res = await request(app).post('/api/auth/users').set(as('admin')).send({ username: 'evil_root', password: STRONG, role: 'super_admin' });
    expect(res.status).toBe(403);
    expect(mockCreate).not.toHaveBeenCalled();
  });

  it('a super_admin still can', async () => {
    const res = await request(app).post('/api/auth/users').set(as('super_admin')).send({ username: 'root2', password: STRONG, role: 'super_admin' });
    expect(res.status).toBeLessThan(300);
  });

  it('an admin still creates ordinary staff', async () => {
    const res = await request(app).post('/api/auth/users').set(as('admin')).send({ username: 'infirmier2', password: STRONG, role: 'infirmier' });
    expect(res.status).toBeLessThan(300);
  });

  it('an admin cannot promote someone to super_admin', async () => {
    const res = await request(app).put('/api/auth/users/60').set(as('admin')).send({ role: 'super_admin' });
    expect(res.status).toBe(403);
    expect(mockUpdate).not.toHaveBeenCalled();
  });

  it('an unknown role is refused', async () => {
    const res = await request(app).put('/api/auth/users/60').set(as('admin')).send({ role: 'pirate' });
    expect(res.status).toBe(400);
    expect(mockUpdate).not.toHaveBeenCalled();
  });

  it.each([
    ['edit', (r: ReturnType<typeof request>) => r.put('/api/auth/users/50').send({ nom: 'X' })],
    ['reset its password', (r: ReturnType<typeof request>) => r.post('/api/auth/users/50/reset-password').send({ new_password: STRONG })],
    ['suspend it', (r: ReturnType<typeof request>) => r.post('/api/auth/users/50/suspend')],
    ['delete it', (r: ReturnType<typeof request>) => r.delete('/api/auth/users/50')],
    ['impersonate it', (r: ReturnType<typeof request>) => r.post('/api/auth/impersonate/50')],
  ])('an admin cannot %s on a super_admin account', async (_label, call) => {
    const res = await call(request(app)).set(as('admin'));
    expect(res.status).toBe(403);
    expect(res.body.token).toBeUndefined();
    expect(mockUpdate).not.toHaveBeenCalled();
    expect(mockDelete).not.toHaveBeenCalled();
  });

  it('an admin can still impersonate ordinary staff', async () => {
    const res = await request(app).post('/api/auth/impersonate/60').set(as('admin'));
    expect(res.status).toBe(200);
    expect(res.body.token).toBeTruthy();
  });
});
