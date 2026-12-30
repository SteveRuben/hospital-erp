/**
 * Pharmacy list shapes (supertest, mocked Prisma). The pharmacy page reads
 * snake_case fields; stock, alerts and dispensations were sent in Prisma's
 * camelCase, so the minimum level and expiry never showed, a low lot was
 * never highlighted, and dispensations showed "Invalid Date" and no quantity.
 */
import { describe, it, expect, beforeEach, jest } from '@jest/globals';
import jwt from 'jsonwebtoken';

const lot = { id: 1, medicamentId: 3, lot: 'AL-2405', dateExpiration: new Date('2027-01-15'), quantite: 6, quantiteMin: 20,
  prixAchat: null, fournisseur: 'CENAME', dateEntree: new Date('2026-12-30'), createdAt: new Date('2026-12-30') };
const disp = { id: 4, patientId: 7, prescriptionId: null, medicamentId: 3, quantiteDelivree: 12, dispenseurId: 1,
  dateDispensation: new Date('2026-12-30T08:00:00Z'), notes: null };

jest.unstable_mockModule('../config/db.js', () => {
  const prisma = {
    stock: { findMany: jest.fn(async () => [lot]) },
    medicament: { findMany: jest.fn(async () => [{ id: 3, nom: 'Artéméther', forme: 'Comprimé', dci: 'AL' }]) },
    dispensation: { findMany: jest.fn(async () => [disp]) },
    patient: { findMany: jest.fn(async () => [{ id: 7, nom: 'Mbarga', prenom: 'Jean' }]) },
    user: { findMany: jest.fn(async () => [{ id: 1, nom: 'Diallo', prenom: 'Awa' }]) },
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




const get = (url: string) => request(app).get(url).set('Authorization', `Bearer ${adminToken()}`);

describe('pharmacy lists use the field names the page reads', () => {
  beforeEach(() => {
    mockIsTokenBlacklisted.mockResolvedValue(false);
    mockIsSessionExpired.mockResolvedValue(false);
    mockRecordActivity.mockResolvedValue();
  });

  it('stock: minimum level and expiry date', async () => {
    const res = await get('/api/pharmacie/stock');
    expect(res.status).toBe(200);
    expect(res.body[0]).toMatchObject({ quantite: 6, quantite_min: 20, medicament_nom: 'Artéméther' });
    expect(String(res.body[0].date_expiration)).toMatch(/^2027-01-15/);
  });

  it('alerts: low-stock items carry the minimum level and expiry date', async () => {
    const res = await get('/api/pharmacie/alertes');
    expect(res.status).toBe(200);
    expect(res.body.stockBas[0]).toMatchObject({ quantite_min: 20, medicament_nom: 'Artéméther' });
    expect(String(res.body.stockBas[0].date_expiration)).toMatch(/^2027-01-15/);
  });

  it('dispensations: date and quantity delivered', async () => {
    const res = await get('/api/pharmacie/dispensations');
    expect(res.status).toBe(200);
    expect(res.body[0]).toMatchObject({ quantite_delivree: 12, patient_nom: 'Mbarga', dispenseur_prenom: 'Awa' });
    expect(String(res.body[0].date_dispensation)).toMatch(/^2026-12-30/);
  });
});
