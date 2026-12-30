/**
 * Concept dictionary shape. Prisma returns valeurMin/valeurMax/codeExterne but
 * the page reads valeur_min/valeur_max/code_externe: the range column was
 * always "-" and external codes were blank in the detail view.
 */
import { describe, it, expect, beforeEach, jest } from '@jest/globals';
import jwt from 'jsonwebtoken';

const temp = { id: 3, code: 'TEMP', nom: 'Température', classe: 'finding', datatype: 'numeric', unite: '°C', valeurMin: 35, valeurMax: 42, actif: true, description: null };

jest.unstable_mockModule('../config/db.js', () => {
  const prisma = {
    concept: { findMany: jest.fn(async () => [temp]), findUnique: jest.fn(async () => temp) },
    conceptNom: { findMany: jest.fn(async () => []) },
    conceptMapping: { findMany: jest.fn(async () => [{ id: 1, conceptId: 3, source: 'LOINC', codeExterne: '8310-5' }]) },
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

describe('concepts shape', () => {
  beforeEach(() => {
    mockIsTokenBlacklisted.mockResolvedValue(false);
    mockIsSessionExpired.mockResolvedValue(false);
    mockRecordActivity.mockResolvedValue();
  });

  it('list sends valeur_min and valeur_max', async () => {
    const res = await request(app).get('/api/concepts').set(auth());
    expect(res.status).toBe(200);
    expect(res.body[0]).toMatchObject({ valeur_min: 35, valeur_max: 42 });
  });

  it('detail sends the range and code_externe on mappings', async () => {
    const res = await request(app).get('/api/concepts/3').set(auth());
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ valeur_min: 35, valeur_max: 42 });
    expect(res.body.mappings[0]).toMatchObject({ source: 'LOINC', code_externe: '8310-5' });
  });
});
