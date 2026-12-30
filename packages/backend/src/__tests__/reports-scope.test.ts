/**
 * Reports respect the site and the chef_pole limit. Before, every report
 * counted every site's money and patients, and a chef_pole saw the whole
 * hospital's clinical activity.
 */
import { describe, it, expect, beforeEach, jest } from '@jest/globals';
import jwt from 'jsonwebtoken';
import { Prisma } from '@prisma/client';

const rawCalls: Prisma.Sql[] = [];

// Any prisma model/method: empty results by default, overridable per test.
const overrides: Record<string, (...a: unknown[]) => unknown> = {};
const calls: Record<string, unknown[][]> = {};
const fallback = (method: string): unknown => {
  if (method === 'findMany' || method === 'groupBy') return [];
  if (method === 'count') return 0;
  if (method === 'aggregate') return { _sum: {}, _count: { _all: 0 } };
  if (method.startsWith('find')) return null;
  return {};
};
const model = (name: string) => new Proxy({}, {
  get: (_t, method: string) => async (...a: unknown[]) => {
    (calls[`${name}.${method}`] ??= []).push(a);
    const o = overrides[`${name}.${method}`];
    return o ? o(...a) : fallback(method);
  },
});
const prismaProxy: Record<string, unknown> = new Proxy({}, {
  get: (_t, key: string) => {
    if (key === '$queryRaw') return async (strings: TemplateStringsArray, ...values: unknown[]) => { rawCalls.push(Prisma.sql(strings, ...(values as Prisma.Sql[]))); return []; };
    if (key === '$executeRaw' || key === '$queryRawUnsafe') return async () => [];
    if (key === '$transaction') return async (fn: unknown) => (typeof fn === 'function' ? fn(prismaProxy) : Promise.all(fn as unknown[]));
    if (key === 'then') return undefined;
    return model(key);
  },
});
jest.unstable_mockModule('../config/db.js', () => ({ prisma: prismaProxy, query: jest.fn(async () => ({ rows: [] })), pool: {}, getClient: jest.fn(), default: { prisma: prismaProxy } }));

const mockInvalidate = jest.fn(async (_id: number) => {});
const mockIsTokenBlacklisted = jest.fn(async (_t: string) => false);
jest.unstable_mockModule('../services/session.js', () => ({
  isTokenBlacklisted: mockIsTokenBlacklisted,
  recordActivity: jest.fn(async () => {}),
  isSessionExpired: jest.fn(async () => false),
  blacklistToken: jest.fn(async () => {}),
  invalidateUserSessions: mockInvalidate,
  getSessionTimeoutMs: jest.fn(async () => 30 * 60 * 1000),
  getSessionStoreStatus: () => ({ store: 'memory', redisConfigured: false, degraded: false, lastError: null }),
  invalidateSessionTimeoutCache: jest.fn(),
  default: {},
}));
jest.unstable_mockModule('../services/audit.js', () => ({ logAudit: jest.fn(async () => {}), auditCreate: jest.fn(async () => {}), auditUpdate: jest.fn(async () => {}), auditDelete: jest.fn(async () => {}), default: {} }));
jest.unstable_mockModule('../services/reference.js', () => ({ generatePatientReferenceId: jest.fn(async () => 'T-1'), generateReference: jest.fn(async () => 'T-1'), invalidateCache: jest.fn(), default: {} }));

const JWT_SECRET = 'test-secret-do-not-use-in-production-xxxxxxxxxxxxxxxx';
process.env.JWT_SECRET = JWT_SECRET;
process.env.NODE_ENV = 'test';

const { default: app } = await import('../app.js');
const { default: request } = await import('supertest');

const tokenFor = (role: string, facilityId?: number) => jwt.sign({ id: 7, username: `u_${role}`, role, ...(facilityId ? { facilityId } : {}) }, JWT_SECRET, { algorithm: 'HS256', expiresIn: '1h', issuer: 'hospital-erp', audience: 'hospital-erp-frontend' });
const get = (path: string, role: string, facilityId?: number) => request(app).get(path).set('Authorization', `Bearer ${tokenFor(role, facilityId)}`);
// The report query is the last raw query of the request.
const lastSql = () => rawCalls[rawCalls.length - 1];

beforeEach(() => { rawCalls.length = 0; });

describe('money reports are limited to the site', () => {
  for (const path of ['/api/reports/recettes-mensuelles', '/api/reports/depenses-mensuelles', '/api/reports/modes-paiement', '/api/reports/recettes-service']) {
    it(`${path} — site-bound accountant`, async () => {
      expect((await get(path, 'comptable', 4)).status).toBe(200);
      expect(lastSql().sql).toMatch(/facility_id = \?/);
      expect(lastSql().values).toContain(4);
    });
    it(`${path} — accountant without a site sees all`, async () => {
      await get(path, 'comptable');
      expect(lastSql().sql).not.toMatch(/facility_id = \?/);
    });
  }
});

describe('clinical reports are limited to the patients the caller may see', () => {
  const clinical = ['/api/reports/patients-periode', '/api/reports/top-diagnostics', '/api/reports/activite-labo', '/api/reports/labo-par-periode', '/api/reports/patients-by-service-period', '/api/reports/consultations-medecin'];
  for (const path of clinical) {
    it(`${path} — site-bound admin`, async () => {
      expect((await get(path, 'admin', 4)).status).toBe(200);
      expect(lastSql().sql).toMatch(/IN \(SELECT id FROM patients WHERE facility_id = \? OR facility_id IS NULL\)/);
    });
    it(`${path} — chef_pole with no patients in the pôle gets nothing`, async () => {
      expect((await get(path, 'chef_pole')).status).toBe(200);
      expect(lastSql().sql).toMatch(/AND FALSE/);
    });
  }
});
