/**
 * Medical orders list (supertest, mocked Prisma). The page reads
 * snake_case: the order type came only as camelCase `typeOrder`, so the Type
 * column was always blank. "All statuses" sent no status and the server
 * fell back to 'actif', so the filter could never show completed,
 * cancelled or new orders together.
 */
import { describe, it, expect, beforeEach, jest } from '@jest/globals';
import jwt from 'jsonwebtoken';

const row = { id: 3, reference: 'ORD-0003', patientId: 7, conceptId: 2, typeOrder: 'test_labo', urgence: 'urgent', statut: 'complete',
  instructions: null, dosage: null, frequence: null, duree: null, voie: null, ordererId: 1, createdAt: new Date('2026-12-30'),
  concept: { nom: 'NFS', code: 'NFS' }, orderer: { nom: 'Diallo', prenom: 'Awa' }, patient: { nom: 'Mbarga', prenom: 'Jean' } };
const mockFindMany = jest.fn<(args: { where: Record<string, unknown> }) => Promise<unknown[]>>(async () => [row]);
const mockCount = jest.fn<(args: { where: Record<string, unknown> }) => Promise<number>>(async () => 1);

jest.unstable_mockModule('../services/access-control.js', () => ({
  canAccessPatient: jest.fn(async () => true),
  accessiblePatientIds: jest.fn(async () => null),
  patientAccessScope: jest.fn(async () => ({ kind: 'all' })),
  default: {},
}));

jest.unstable_mockModule('../config/db.js', () => {
  const prisma = {
    order: { findMany: mockFindMany, count: mockCount },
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




const get = (url: string) => request(app).get(url).set('Authorization', `Bearer ${adminToken()}`);

describe('GET /api/orders', () => {
  beforeEach(() => {
    mockIsTokenBlacklisted.mockResolvedValue(false);
    mockIsSessionExpired.mockResolvedValue(false);
    mockRecordActivity.mockResolvedValue();
    mockFindMany.mockClear();
  });

  it('sends the order type in snake_case', async () => {
    const res = await get('/api/orders?statut=complete');
    expect(res.status).toBe(200);
    expect(res.body.data[0]).toMatchObject({ type_order: 'test_labo', concept_nom: 'NFS', orderer_prenom: 'Awa', patient_nom: 'Mbarga' });
  });

  it('statut=tous lists every status', async () => {
    await get('/api/orders?statut=tous');
    expect(mockFindMany.mock.calls[0][0].where).not.toHaveProperty('statut');
  });

  it('still defaults to active orders when no status is given', async () => {
    await get('/api/orders');
    expect(mockFindMany.mock.calls[0][0].where).toMatchObject({ statut: 'actif' });
  });
});
