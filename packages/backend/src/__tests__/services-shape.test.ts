/**
 * Services (departments) API shape. The pages read snake_case parent_id but
 * Prisma returns parentId: every sub-department showed as a top-level one,
 * and saving one from the edit form sent parent_id null — silently detaching
 * it from its parent.
 */
import { describe, it, expect, beforeEach, jest } from '@jest/globals';
import jwt from 'jsonwebtoken';

const sub = { id: 5, nom: 'Pédiatrie A', description: null, parentId: 2, prix: '1500', poids: 1, code: 'PED_A', actif: true,
  facilityId: 1, chefMedecinUserId: 9, createdAt: new Date('2026-12-30') };
const mockFindMany = jest.fn(async () => [sub]);
const mockFindUnique = jest.fn(async () => sub);

jest.unstable_mockModule('../config/db.js', () => {
  const prisma = {
    service: { findMany: mockFindMany, findUnique: mockFindUnique },
    setting: { findMany: jest.fn(async () => []) },
    auditLog: { create: jest.fn() },
    $queryRaw: jest.fn(async () => [{ nb_consultations: 0, nb_patients: 0, recettes: 0 }]),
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




const get = (url: string) => request(app).get(url).set('Authorization', `Bearer ${adminToken()}`);

describe('GET /api/services', () => {
  beforeEach(() => {
    mockIsTokenBlacklisted.mockResolvedValue(false);
    mockIsSessionExpired.mockResolvedValue(false);
    mockRecordActivity.mockResolvedValue();
  });

  it('list sends parent_id and the other keys in snake_case', async () => {
    const res = await get('/api/services');
    expect(res.status).toBe(200);
    expect(res.body[0]).toMatchObject({ parent_id: 2, facility_id: 1, chef_medecin_user_id: 9, parentId: 2 });
  });

  it('detail sends parent_id so the edit form keeps the parent', async () => {
    const res = await get('/api/services/5');
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ parent_id: 2, facility_id: 1, chef_medecin_user_id: 9 });
  });
});
