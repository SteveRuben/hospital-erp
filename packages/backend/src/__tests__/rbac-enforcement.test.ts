/**
 * Server-side RBAC (OWASP A01). Before this, pages were hidden by role in
 * the app but the API answered anyone signed in: a lab technician could read
 * takings, expenses, invoices and every report; any role could move pharmacy
 * stock or text any patient; a doctor could print another doctor's patient's
 * results. Super admins were refused by every admin-only route. Changing a
 * user's role or deleting the account left their sessions alive, and the
 * payment webhook accepted unsigned calls.
 */
import { describe, it, expect, beforeEach, jest } from '@jest/globals';
import jwt from 'jsonwebtoken';
import crypto from 'crypto';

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
    if (key === '$queryRaw' || key === '$executeRaw' || key === '$queryRawUnsafe') return async () => [];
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

const token = (role: string, id = 7) => jwt.sign({ id, username: `u_${role}`, role }, JWT_SECRET, { algorithm: 'HS256', expiresIn: '1h', issuer: 'hospital-erp', audience: 'hospital-erp-frontend' });
const as = (role: string) => ({ Authorization: `Bearer ${token(role)}` });

beforeEach(() => {
  for (const k of Object.keys(overrides)) delete overrides[k];
  for (const k of Object.keys(calls)) delete calls[k];
  mockInvalidate.mockClear();
  delete process.env.REMITA_WEBHOOK_SECRET;
});

describe('money and reports are not readable by every role', () => {
  const reads = ['/api/finances/recettes', '/api/finances/depenses', '/api/finances/caisse', '/api/finances/bilan', '/api/facturation/factures', '/api/facturation/factures/1', '/api/facturation/caisse', '/api/reports/recettes-mensuelles', '/api/reports/top-diagnostics'];
  it.each(reads)('%s refuses a lab technician', async (url) => {
    expect((await request(app).get(url).set(as('laborantin'))).status).toBe(403);
  });
  it.each(reads)('%s still answers an accountant', async (url) => {
    expect((await request(app).get(url).set(as('comptable'))).status).not.toBe(403);
  });
});

describe('pharmacy stock', () => {
  it('a receptionist cannot move stock or sell', async () => {
    expect((await request(app).post('/api/pharmacie/mouvements').set(as('reception')).send({ medicament_id: 1, type_mouvement: 'sortie', quantite: 5 })).status).toBe(403);
    expect((await request(app).post('/api/pharmacie/vente').set(as('reception')).send({ items: [{ medicament_id: 1, quantite: 1 }] })).status).toBe(403);
    expect((await request(app).post('/api/pharmacie/dispensations').set(as('reception')).send({ medicament_id: 1, quantite_delivree: 1 })).status).toBe(403);
  });
  it('a pharmacist still can', async () => {
    expect((await request(app).post('/api/pharmacie/vente').set(as('pharmacien')).send({ items: [{ medicament_id: 1, quantite: 1 }] })).status).not.toBe(403);
  });
});

describe('patient messages', () => {
  it('a lab technician cannot send free text to a patient', async () => {
    expect((await request(app).post('/api/notifications/send').set(as('laborantin')).send({ patient_id: 5, message: 'hi' })).status).toBe(403);
  });
  it('a doctor cannot text a patient who is not theirs', async () => {
    expect((await request(app).post('/api/notifications/send').set(as('medecin')).send({ patient_id: 5, message: 'hi' })).status).toBe(403);
  });
});

describe('patient-scoped prints and logs', () => {
  // The doctor has no attribution/consultation with patient 5 ($queryRaw → []).
  it.each(['/api/print/labo/5', '/api/print/ordonnance/5', '/api/export/etiquette/5', '/api/export/carte/5', '/api/notifications/log/5'])('%s refuses a doctor without access', async (url) => {
    expect((await request(app).get(url).set(as('medecin'))).status).toBe(403);
  });
});

describe('super admin', () => {
  it('can list users (admin-only routes accept super_admin)', async () => {
    expect((await request(app).get('/api/auth/users').set(as('super_admin'))).status).not.toBe(403);
  });
});

describe('sessions end when access changes', () => {
  it('changing a role ends that user\'s sessions', async () => {
    overrides['user.findUnique'] = async () => ({ id: 9, role: 'medecin', username: 'dr', facilityId: null });
    overrides['user.update'] = async () => ({ id: 9, role: 'reception', username: 'dr' });
    const res = await request(app).put('/api/auth/users/9').set(as('admin')).send({ role: 'reception' });
    expect(res.status).toBe(200);
    expect(mockInvalidate).toHaveBeenCalledWith(9);
  });
  it('deleting a user ends their sessions', async () => {
    overrides['user.findUnique'] = async () => ({ id: 9, role: 'medecin', username: 'dr', facilityId: null });
    const res = await request(app).delete('/api/auth/users/9').set(as('admin'));
    expect(res.status).toBe(200);
    expect(mockInvalidate).toHaveBeenCalledWith(9);
  });
});

describe('payment webhook', () => {
  const body = JSON.stringify({ reference: 'PAY-1', status: 'success' });
  const post = (sig?: string) => {
    const r = request(app).post('/api/payments/webhook/remita').set('Content-Type', 'application/json');
    return (sig ? r.set('X-Remita-Signature', sig) : r).send(body);
  };
  it('is refused while no shared secret is configured', async () => {
    expect((await post('anything')).status).toBe(503);
    expect(calls['paymentIntent.update']).toBeUndefined();
  });
  it('rejects a wrong signature', async () => {
    process.env.REMITA_WEBHOOK_SECRET = 's3cret';
    expect((await post('deadbeef')).status).toBe(401);
    expect(calls['paymentIntent.update']).toBeUndefined();
  });
  it('accepts a correct HMAC-SHA256 of the raw body', async () => {
    process.env.REMITA_WEBHOOK_SECRET = 's3cret';
    overrides['paymentIntent.findUnique'] = async () => ({ id: 1, reference: 'PAY-1', statut: 'pending' });
    const sig = crypto.createHmac('sha256', 's3cret').update(body).digest('hex');
    expect((await post(sig)).status).toBe(200);
    expect(calls['paymentIntent.update']).toHaveLength(1);
  });
});

describe('user administration stays within the admin\'s facility', () => {
  const asAdminOf = (facilityId: number) => ({ Authorization: `Bearer ${jwt.sign({ id: 3, username: 'adm', role: 'admin', facilityId }, JWT_SECRET, { algorithm: 'HS256', expiresIn: '1h', issuer: 'hospital-erp', audience: 'hospital-erp-frontend' })}` });
  const pwd = 'Str0ng!Passw0rd#2026';

  it('lists only that facility\'s users (and unassigned ones)', async () => {
    await request(app).get('/api/auth/users').set(asAdminOf(1));
    const where = (calls['user.findMany']?.[0]?.[0] as { where?: unknown })?.where;
    expect(where).toEqual({ OR: [{ facilityId: 1 }, { facilityId: null }] });
  });
  it('cannot change a user of another facility', async () => {
    overrides['user.findUnique'] = async () => ({ id: 9, role: 'medecin', facilityId: 2 });
    expect((await request(app).put('/api/auth/users/9').set(asAdminOf(1)).send({ nom: 'X' })).status).toBe(403);
    expect((await request(app).post('/api/auth/users/9/suspend').set(asAdminOf(1))).status).toBe(403);
    expect((await request(app).post('/api/auth/impersonate/9').set(asAdminOf(1))).status).toBe(403);
  });
  it('creates users in its own facility whatever the form says', async () => {
    await request(app).post('/api/auth/users').set(asAdminOf(1)).send({ username: 'new_user', password: pwd, role: 'medecin', nom: 'N', prenom: 'P', facility_id: 2 });
    const data = (calls['user.create']?.[0]?.[0] as { data: { facility?: unknown } }).data;
    expect(data.facility).toEqual({ connect: { id: 1 } });
  });
  it('imported users land in the admin\'s facility', async () => {
    await request(app).post('/api/import/users').set(asAdminOf(1)).attach('file', Buffer.from('username;role;nom\nimp_one;medecin;A'), { filename: 'u.csv', contentType: 'text/csv' });
    const data = (calls['user.create']?.[0]?.[0] as { data: { facilityId?: number } }).data;
    expect(data.facilityId).toBe(1);
  });
});

describe('chat moderation treats super admins as admins', () => {
  it('a super admin may create a custom channel', async () => {
    overrides['channel.create'] = async () => ({ id: 3 });
    const res = await request(app).post('/api/chat/channels').set(as('super_admin')).send({ type: 'custom', name: 'Garde' });
    expect(res.status).toBe(201);
  });
  it('a super admin may delete another user\'s message', async () => {
    overrides['chatMessage.findUnique'] = async () => ({ authorId: 99, channelId: 3 });
    const res = await request(app).delete('/api/chat/messages/5').set(as('super_admin'));
    expect(res.status).toBe(200);
  });
  it('a nurse still may not delete another user\'s message', async () => {
    overrides['chatMessage.findUnique'] = async () => ({ authorId: 99, channelId: 3 });
    expect((await request(app).delete('/api/chat/messages/5').set(as('infirmier'))).status).toBe(403);
  });
});
