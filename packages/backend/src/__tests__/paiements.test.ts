/**
 * Invoice payments (supertest, mocked Prisma). A payment used to be stored
 * without looking at the invoice: overpaying, paying a settled or cancelled
 * invoice, or a missing one all went through, and each payment was copied
 * into the day's cash takings.
 */
import { describe, it, expect, beforeEach, jest } from '@jest/globals';
import jwt from 'jsonwebtoken';

const mockFactureFind = jest.fn<(args: unknown) => Promise<unknown>>();
const mockPaiementCreate = jest.fn<(args: unknown) => Promise<unknown>>();
const mockBill = jest.fn<(args: unknown) => Promise<unknown>>();

jest.unstable_mockModule('../config/db.js', () => {
  const prisma = {
    facture: { findUnique: mockFactureFind, update: jest.fn(async () => ({})) },
    paiement: { create: mockPaiementCreate, aggregate: jest.fn(async () => ({ _sum: { montant: 4000 } })) },
    setting: { findMany: jest.fn(async () => []) },
    auditLog: { create: jest.fn() },
    $queryRaw: jest.fn(async () => []),
  };
  return { prisma, query: jest.fn(), pool: {}, getClient: jest.fn(), default: { prisma } };
});
jest.unstable_mockModule('../services/billing.js', () => ({
  billPaiement: mockBill,
  recordActeRevenue: jest.fn(async () => null), billConsultation: jest.fn(async () => null),
  billPharmacie: jest.fn(async () => null), billDispensation: jest.fn(async () => null),
  billImagerie: jest.fn(async () => null), billVaccination: jest.fn(async () => null),
  billHospitalisation: jest.fn(async () => null), default: {},
}));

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




const invoice = (statut: string, total: number, paye: number) => ({ id: 9, statut, montantTotal: total, montantPaye: paye, patientId: 7 });
const pay = (montant: number) => request(app).post('/api/facturation/paiements')
  .set('Authorization', `Bearer ${adminToken()}`).send({ facture_id: 9, montant, mode_paiement: 'especes' });

describe('invoice payments are checked against the invoice', () => {
  beforeEach(() => {
    mockFactureFind.mockReset();
    mockPaiementCreate.mockReset();
    mockPaiementCreate.mockResolvedValue({ id: 1 });
    mockBill.mockReset();
    mockBill.mockResolvedValue(1);
    mockIsTokenBlacklisted.mockResolvedValue(false);
    mockIsSessionExpired.mockResolvedValue(false);
    mockRecordActivity.mockResolvedValue();
  });

  it('accepts a payment up to the amount still owed', async () => {
    mockFactureFind.mockResolvedValue(invoice('partielle', 10000, 6000));
    const res = await pay(4000);
    expect(res.status).toBe(201);
    expect(mockPaiementCreate).toHaveBeenCalledTimes(1);
  });

  it('refuses more than the amount still owed', async () => {
    mockFactureFind.mockResolvedValue(invoice('partielle', 10000, 6000));
    const res = await pay(5000);
    expect(res.status).toBe(400);
    expect(mockPaiementCreate).not.toHaveBeenCalled();
    expect(mockBill).not.toHaveBeenCalled();
  });

  it('refuses a payment on a settled invoice', async () => {
    mockFactureFind.mockResolvedValue(invoice('payee', 10000, 10000));
    expect((await pay(100)).status).toBe(409);
    expect(mockPaiementCreate).not.toHaveBeenCalled();
  });

  it('refuses a payment on a cancelled invoice', async () => {
    mockFactureFind.mockResolvedValue(invoice('annulee', 10000, 0));
    expect((await pay(100)).status).toBe(409);
    expect(mockPaiementCreate).not.toHaveBeenCalled();
  });

  it('refuses a payment on an invoice that does not exist', async () => {
    mockFactureFind.mockResolvedValue(null);
    expect((await pay(100)).status).toBe(404);
    expect(mockPaiementCreate).not.toHaveBeenCalled();
  });
});
