/**
 * Routes count days in hospital time (UTC+1), not in the server's UTC.
 * The clock is frozen at 2026-12-31 23:30 UTC = 00:30 on 1 January at the
 * hospital: every "today" below must be 2027-01-01.
 */
import { describe, it, expect, beforeEach, afterAll, jest } from '@jest/globals';
import jwt from 'jsonwebtoken';
import { Prisma } from '@prisma/client';

const rawCalls: Prisma.Sql[] = [];
let rawResult: (sql: Prisma.Sql) => unknown[] = () => [];

const overrides: Record<string, (...a: unknown[]) => unknown> = {};
const calls: Record<string, unknown[][]> = {};
const fallback = (method: string): unknown => {
  if (method === 'findMany' || method === 'groupBy') return [];
  if (method === 'count') return 0;
  if (method === 'aggregate') return { _sum: {}, _count: { _all: 0 } };
  if (method.startsWith('find')) return null;
  return { id: 1 };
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
    if (key === '$queryRaw') return async (strings: TemplateStringsArray, ...values: unknown[]) => {
      const sql = Prisma.sql(strings, ...(values as Prisma.Sql[]));
      rawCalls.push(sql);
      return rawResult(sql);
    };
    if (key === '$executeRaw' || key === '$queryRawUnsafe') return async () => [];
    if (key === '$transaction') return async (fn: unknown) => (typeof fn === 'function' ? fn(prismaProxy) : Promise.all(fn as unknown[]));
    if (key === 'then') return undefined;
    return model(key);
  },
});
jest.unstable_mockModule('../config/db.js', () => ({ prisma: prismaProxy, query: jest.fn(async () => ({ rows: [] })), pool: {}, getClient: jest.fn(), default: { prisma: prismaProxy } }));
jest.unstable_mockModule('../services/session.js', () => ({
  isTokenBlacklisted: jest.fn(async () => false),
  recordActivity: jest.fn(async () => {}),
  isSessionExpired: jest.fn(async () => false),
  blacklistToken: jest.fn(async () => {}),
  invalidateUserSessions: jest.fn(async () => {}),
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

const token = (role: string) => jwt.sign({ id: 7, username: `u_${role}`, role }, JWT_SECRET, { algorithm: 'HS256', expiresIn: '1h', issuer: 'hospital-erp', audience: 'hospital-erp-frontend' });
const get = (path: string, role = 'admin') => request(app).get(path).set('Authorization', `Bearer ${token(role)}`);
const post = (path: string, body: object, role = 'admin') => request(app).post(path).set('Authorization', `Bearer ${token(role)}`).set('X-Auth-Mode', 'bearer').send(body);
const allValues = () => rawCalls.flatMap(s => s.values);
const allSql = () => rawCalls.map(s => s.sql).join('\n');

// Only Date is frozen: supertest needs the real timers.
jest.useFakeTimers({
  now: new Date('2026-12-31T23:30:00Z'),
  doNotFake: ['hrtime', 'nextTick', 'performance', 'queueMicrotask', 'setImmediate', 'clearImmediate', 'setInterval', 'clearInterval', 'setTimeout', 'clearTimeout'],
});
afterAll(() => { jest.useRealTimers(); });

beforeEach(() => {
  rawCalls.length = 0;
  rawResult = () => [];
  for (const k of Object.keys(calls)) delete calls[k];
  for (const k of Object.keys(overrides)) delete overrides[k];
});

describe('appointments', () => {
  it('a typed 15:30 is stored as 15:30 at the hospital (14:30 UTC)', async () => {
    const res = await post('/api/rendezvous', { patient_id: 1, medecin_id: 2, date_rdv: '2027-01-02T15:30' });
    expect(res.status).toBe(201);
    const data = (calls['rendezVous.create'][0][0] as { data: { dateRdv: Date } }).data;
    expect(data.dateRdv.toISOString()).toBe('2027-01-02T14:30:00.000Z');
  });

  it("today's appointments use the hospital day", async () => {
    expect((await get('/api/rendezvous/today')).status).toBe(200);
    expect(allSql()).toMatch(/AT TIME ZONE/);
    expect(allValues()).toEqual(expect.arrayContaining(['2027-01-01', 'Africa/Douala']));
    expect(allSql()).not.toMatch(/CURRENT_DATE/);
  });

  it('a day filter compares hospital days', async () => {
    await get('/api/rendezvous?date=2027-01-01');
    expect(allSql()).toMatch(/DATE\(\(r\.date_rdv\) AT TIME ZONE 'UTC' AT TIME ZONE \?\) = \?::date/);
  });
});

describe('queue', () => {
  it("today's queue uses the hospital day", async () => {
    expect((await get('/api/file-attente')).status).toBe(200);
    expect(allSql()).not.toMatch(/CURRENT_DATE/);
    expect(allValues()).toContain('2027-01-01');
  });
});

describe('cash desk', () => {
  it('a payment at 00:30 belongs to the new day', async () => {
    const res = await post('/api/finances/recettes', { type_acte: 'consultation', montant: 5000 }, 'comptable');
    expect(res.status).toBe(201);
    const data = (calls['recette.create'][0][0] as { data: { dateRecette: Date } }).data;
    expect(data.dateRecette.toISOString()).toBe('2027-01-01T00:00:00.000Z');
  });

  it('an expense with no date belongs to the hospital day', async () => {
    const res = await post('/api/finances/depenses', { type_depense: 'achat', nature: 'fournitures', montant: 1000 }, 'comptable');
    expect(res.status).toBe(201);
    const data = (calls['depense.create'][0][0] as { data: { dateDepense: Date } }).data;
    expect(data.dateDepense.toISOString()).toBe('2027-01-01T00:00:00.000Z');
  });

  it("the cash balance is for the hospital's today", async () => {
    rawResult = (sql) => (sql.sql.includes('clotures_caisse') ? [] : [{ total: 0 }]);
    const res = await get('/api/finances/caisse', 'comptable');
    expect(res.status).toBe(200);
    expect(res.body.date).toBe('2027-01-01');
  });

  it('the December statement ends on the 31st', async () => {
    rawResult = () => [];
    await get('/api/finances/bilan?annee=2026&mois=12', 'comptable');
    expect(allValues()).toContain('2026-12-31');
    expect(allValues()).not.toContain('2026-12-30');
  });
});

describe('dashboard and reports', () => {
  it("the dashboard counts the hospital's today and month", async () => {
    rawResult = () => [{ total: 0 }];
    await get('/api/dashboard');
    expect(allValues()).toContain('2027-01-01');
    expect(allValues()).toContain('2027-02-01'); // end of January, exclusive
    expect(allValues()).not.toContain('2026-12-31');
  });

  it('monthly patient counts are grouped by hospital month', async () => {
    await get('/api/reports/patients-periode');
    expect(allSql()).toMatch(/TO_CHAR\(\(\(created_at\) AT TIME ZONE 'UTC' AT TIME ZONE \?\), 'YYYY-MM'\)/);
    expect(allSql()).toMatch(/GROUP BY mois/);
  });
});

describe('frontend gets the zone', () => {
  it('the public branding payload carries it', async () => {
    const res = await request(app).get('/api/settings/branding');
    expect(res.body.timezone).toBe('Africa/Douala');
  });
});
