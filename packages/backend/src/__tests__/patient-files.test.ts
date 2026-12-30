/**
 * Patient files (supertest, mocked Prisma, real files in a temp folder name).
 *
 * Imaging files and lab attachments were served by express.static under
 * /uploads with no login at all, behind guessable names (a millisecond
 * timestamp plus the original file name). Only the establishment logo
 * (/uploads/branding) may stay public; patient files go through routes that
 * check the user may see the patient. The old /api/imagerie/file/:filename
 * route built its path from a URL-decoded parameter and is gone.
 */
import { describe, it, expect, beforeAll, afterAll, beforeEach, jest } from '@jest/globals';
import jwt from 'jsonwebtoken';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const here = path.dirname(fileURLToPath(import.meta.url));
const UPLOADS = path.resolve(here, '../../uploads');
const IMG = `test-${process.pid}-scan.png`;
const LAB = `test-${process.pid}-result.pdf`;
const LOGO = `test-${process.pid}-logo.png`;

const image = { id: 11, patientId: 7, medecinId: null, typeExamen: 'Radiographie', description: 'Thorax', dateExamen: new Date('2026-12-30'),
  fichierUrl: `/uploads/imagerie/${IMG}`, fichierNom: 'scan.png', fichierType: 'image/png', createdAt: new Date('2026-12-30') };
const labFile = { id: 21, examenId: 31, fichierUrl: `/uploads/examens/${LAB}`, fichierNom: 'result.pdf', fichierType: 'application/pdf',
  fichierTaille: 4, uploadedById: 1, createdAt: new Date('2026-12-30') };

const mockCanAccess = jest.fn<(u: unknown, id: number) => Promise<boolean>>();
jest.unstable_mockModule('../services/access-control.js', () => ({
  canAccessPatient: mockCanAccess,
  accessiblePatientIds: jest.fn(async () => null),
  patientAccessScope: jest.fn(async () => ({ kind: 'all' })),
  default: {},
}));

jest.unstable_mockModule('../config/db.js', () => {
  const prisma = {
    imagerie: {
      findMany: jest.fn(async () => [image]),
      findUnique: jest.fn(async ({ where }: { where: { id: number } }) => (where.id === image.id ? image : null)),
    },
    examen: { findUnique: jest.fn(async ({ where }: { where: { id: number } }) => (where.id === 31 ? { id: 31, patientId: 7 } : null)) },
    examenFichier: { findFirst: jest.fn(async ({ where }: { where: { id: number; examenId: number } }) => (where.id === 21 && where.examenId === 31 ? labFile : null)) },
    user: { findMany: jest.fn(async () => []) },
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

beforeAll(() => {
  for (const [dir, name, body] of [['imagerie', IMG, 'PNG!'], ['examens', LAB, 'PDF!'], ['branding', LOGO, 'LOGO']]) {
    fs.mkdirSync(path.join(UPLOADS, dir), { recursive: true });
    fs.writeFileSync(path.join(UPLOADS, dir, name), body);
  }
});
afterAll(() => {
  for (const [dir, name] of [['imagerie', IMG], ['examens', LAB], ['branding', LOGO]]) fs.rmSync(path.join(UPLOADS, dir, name), { force: true });
});

beforeEach(() => {
  mockIsTokenBlacklisted.mockResolvedValue(false);
  mockIsSessionExpired.mockResolvedValue(false);
  mockRecordActivity.mockResolvedValue();
  mockCanAccess.mockResolvedValue(true);
});

describe('/uploads is public for the logo only', () => {
  it('does not serve imaging files without a login', async () => {
    expect((await request(app).get(`/uploads/imagerie/${IMG}`)).status).toBe(404);
  });
  it('does not serve lab attachments without a login', async () => {
    expect((await request(app).get(`/uploads/examens/${LAB}`)).status).toBe(404);
  });
  it('still serves the establishment logo', async () => {
    const res = await request(app).get(`/uploads/branding/${LOGO}`);
    expect(res.status).toBe(200);
  });
});

describe('imaging files', () => {
  it('lists images with the field names the page reads', async () => {
    const res = await get('/api/imagerie/7');
    expect(res.status).toBe(200);
    expect(res.body[0]).toMatchObject({ type_examen: 'Radiographie', fichier_type: 'image/png', fichier_nom: 'scan.png' });
    expect(String(res.body[0].date_examen)).toMatch(/^2026-12-30/);
  });
  it('serves the file to a user who may see the patient', async () => {
    const res = await get('/api/imagerie/11/contenu');
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toMatch(/image\/png/);
    expect(mockCanAccess).toHaveBeenCalledWith(expect.anything(), 7);
  });
  it('refuses a user who may not see the patient', async () => {
    mockCanAccess.mockResolvedValue(false);
    expect((await get('/api/imagerie/11/contenu')).status).toBe(403);
  });
  it('404 for an unknown image', async () => {
    expect((await get('/api/imagerie/999/contenu')).status).toBe(404);
  });
  it('the old file-name route cannot reach other files', async () => {
    // Unknown paths fall through to the app's HTML page, so check the body.
    const res = await get('/api/imagerie/file/..%2F..%2Fpackage.json');
    expect(res.text).not.toContain('"dependencies"');
  });
  it('requires a login', async () => {
    expect((await request(app).get('/api/imagerie/11/contenu')).status).toBe(401);
  });
});

describe('lab attachments', () => {
  it('serves the file to a user who may see the patient', async () => {
    const res = await get('/api/laboratoire/31/fichiers/21/contenu');
    expect(res.status).toBe(200);
    expect(res.text || res.body.toString()).toContain('PDF!');
  });
  it('refuses a user who may not see the patient', async () => {
    mockCanAccess.mockResolvedValue(false);
    expect((await get('/api/laboratoire/31/fichiers/21/contenu')).status).toBe(403);
  });
  it('404 for a file of another exam', async () => {
    expect((await get('/api/laboratoire/32/fichiers/21/contenu')).status).toBe(404);
  });
});
