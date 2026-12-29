/**
 * Consultations API (supertest, mocked Prisma): what the consultation form
 * sends must be stored. The create route used to drop the visit reason
 * (motif) and severity; the update route kept only diagnosis, treatment and
 * notes, so edits to the reason, doctor or service were silently lost.
 */
import { describe, it, expect, beforeEach, jest } from '@jest/globals';
import jwt from 'jsonwebtoken';

const mockConsultationCreate = jest.fn<(args: unknown) => Promise<unknown>>();
const mockConsultationUpdate = jest.fn<(args: unknown) => Promise<unknown>>();

jest.unstable_mockModule('../config/db.js', () => {
  const prisma = {
    consultation: { create: mockConsultationCreate, update: mockConsultationUpdate, findMany: jest.fn(async () => []), count: jest.fn(async () => 0) },
    setting: { findMany: jest.fn(async () => []) },
    auditLog: { create: jest.fn() },
    $queryRaw: jest.fn(async () => []),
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



const row = { id: 5, patientId: 7, medecinId: 2, serviceId: 3, dateConsultation: new Date('2026-12-29T10:00:00Z') };
const dataOf = (m: typeof mockConsultationCreate) => (m.mock.calls[0][0] as { data: Record<string, unknown> }).data;

describe('consultations: the form fields are stored', () => {
  beforeEach(() => {
    mockConsultationCreate.mockReset();
    mockConsultationUpdate.mockReset();
    mockIsTokenBlacklisted.mockResolvedValue(false);
    mockIsSessionExpired.mockResolvedValue(false);
    mockRecordActivity.mockResolvedValue();
  });

  it('POST stores the visit reason and severity', async () => {
    mockConsultationCreate.mockResolvedValueOnce(row);
    const res = await request(app).post('/api/consultations').set('Authorization', `Bearer ${adminToken()}`)
      .send({ patient_id: '7', medecin_id: '2', service_id: '', motif: 'Fièvre depuis 3 jours', diagnostic: 'Paludisme', gravite: 'moderee' });
    expect(res.status).toBe(201);
    expect(dataOf(mockConsultationCreate)).toMatchObject({ patientId: 7, medecinId: 2, motif: 'Fièvre depuis 3 jours', diagnostic: 'Paludisme', gravite: 'moderee' });
  });

  it('PUT stores the reason, doctor and service edited on the form', async () => {
    mockConsultationUpdate.mockResolvedValueOnce(row);
    const res = await request(app).put('/api/consultations/5').set('Authorization', `Bearer ${adminToken()}`)
      .send({ patient_id: '7', medecin_id: '4', service_id: '6', motif: 'Contrôle', diagnostic: 'Guéri', traitement: '', notes: '' });
    expect(res.status).toBe(200);
    expect(dataOf(mockConsultationUpdate)).toMatchObject({ motif: 'Contrôle', medecinId: 4, serviceId: 6, diagnostic: 'Guéri' });
  });

  it('PUT never moves the consultation to another patient', async () => {
    mockConsultationUpdate.mockResolvedValueOnce(row);
    await request(app).put('/api/consultations/5').set('Authorization', `Bearer ${adminToken()}`)
      .send({ patient_id: '99', diagnostic: 'x' });
    const data = dataOf(mockConsultationUpdate);
    expect(data).not.toHaveProperty('patientId');
    expect(data).not.toHaveProperty('patient');
  });

  it('PUT leaves out fields the request does not send', async () => {
    mockConsultationUpdate.mockResolvedValueOnce(row);
    await request(app).put('/api/consultations/5').set('Authorization', `Bearer ${adminToken()}`).send({ diagnostic: 'Seul champ' });
    expect(dataOf(mockConsultationUpdate)).toEqual({ diagnostic: 'Seul champ' });
  });
});
