/**
 * Parcours API (supertest, mocked Prisma).
 */
import { describe, it, expect, beforeEach, jest } from '@jest/globals';
import jwt from 'jsonwebtoken';

// ---- Prisma mock ----------------------------------------------------------
const mockParcoursFindFirst = jest.fn<(args: unknown) => Promise<unknown>>();
const mockParcoursCreate    = jest.fn<(args: unknown) => Promise<unknown>>();
const mockPatientFindMany   = jest.fn<(args?: unknown) => Promise<unknown[]>>();
const mockPatientFindUnique = jest.fn<(args: unknown) => Promise<unknown>>();
const mockPatientCount      = jest.fn<(args?: unknown) => Promise<number>>();
const mockPatientCreate     = jest.fn<(args: unknown) => Promise<unknown>>();
const mockPatientUpdate     = jest.fn<(args: unknown) => Promise<unknown>>();
const mockQueryRaw          = jest.fn<(...a: unknown[]) => Promise<unknown[]>>();
const mockSettingFindMany   = jest.fn<(args?: unknown) => Promise<unknown[]>>();

jest.unstable_mockModule('../config/db.js', () => {
  const prisma = {
    patient: {
      findMany: mockPatientFindMany,
      findUnique: mockPatientFindUnique,
      count: mockPatientCount,
      create: mockPatientCreate,
      update: mockPatientUpdate,
    },
    parcoursPatient: { findFirst: mockParcoursFindFirst, create: mockParcoursCreate },
    consultation: { findMany: jest.fn(async () => []), count: jest.fn(async () => 0) },
    examen: { findMany: jest.fn(async () => []), count: jest.fn(async () => 0) },
    recette: { findMany: jest.fn(async () => []) },
    document: { findMany: jest.fn(async () => []) },
    setting: { findMany: mockSettingFindMany },
    auditLog: { create: jest.fn() },
    $queryRaw: mockQueryRaw,
  };
  return { prisma, query: jest.fn(), pool: {}, getClient: jest.fn(), default: { prisma } };
});

// session mock — non-medecin roles can bypass canAccessPatient's DB check entirely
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


/**
 * A newly registered patient is placed in Triage automatically
 * (POST /api/patients). Adding them to the parcours again from the board
 * must not create a second active card for the same patient.
 */
describe('POST /api/parcours', () => {
  beforeEach(() => {
    mockParcoursFindFirst.mockReset();
    mockParcoursCreate.mockReset();
    mockPatientFindUnique.mockReset();
    mockIsTokenBlacklisted.mockResolvedValue(false);
    mockIsSessionExpired.mockResolvedValue(false);
    mockRecordActivity.mockResolvedValue();
    mockPatientFindUnique.mockResolvedValue({ id: 7 });
  });

  it('refuses a second active parcours for the same patient (409, names the existing one)', async () => {
    mockParcoursFindFirst.mockResolvedValueOnce({ id: 31, statut: 'triage' });
    const res = await request(app).post('/api/parcours')
      .set('Authorization', `Bearer ${adminToken()}`).send({ patient_id: 7 });
    expect(res.status).toBe(409);
    expect(res.body.parcours_id).toBe(31);
    expect(mockParcoursCreate).not.toHaveBeenCalled();
    const where = (mockParcoursFindFirst.mock.calls[0][0] as { where: Record<string, unknown> }).where;
    expect(where).toMatchObject({ patientId: 7, statut: { not: 'sortie' } });
  });

  it('creates the parcours when the patient has none active', async () => {
    mockParcoursFindFirst.mockResolvedValueOnce(null);
    mockParcoursCreate.mockResolvedValueOnce({ id: 32, patientId: 7, statut: 'triage' });
    const res = await request(app).post('/api/parcours')
      .set('Authorization', `Bearer ${adminToken()}`).send({ patient_id: 7 });
    expect(res.status).toBe(201);
    expect(mockParcoursCreate).toHaveBeenCalledTimes(1);
  });
});
