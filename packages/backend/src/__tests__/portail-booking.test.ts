/**
 * Booking from the patient portal. Before this, the portal booked any time
 * (past, outside the doctor's hours) and any slot, even one already taken at
 * the desk: the doctor ended up with two patients at 10:30.
 */
import { describe, it, expect, beforeEach, afterAll, jest } from '@jest/globals';
import jwt from 'jsonwebtoken';

const overrides: Record<string, (...a: unknown[]) => unknown> = {};
const fallback = (method: string): unknown => {
  if (method === 'findMany' || method === 'groupBy') return [];
  if (method === 'count') return 0;
  if (method.startsWith('find')) return null;
  return {};
};
const model = (name: string) => new Proxy({}, {
  get: (_t, method: string) => async (...a: unknown[]) => {
    const o = overrides[`${name}.${method}`];
    return o ? o(...a) : fallback(method);
  },
});
const prismaProxy: Record<string, unknown> = new Proxy({}, {
  get: (_t, key: string) => {
    if (key === '$queryRaw' || key === '$executeRaw' || key === '$queryRawUnsafe') return async () => [];
    if (key === 'then') return undefined;
    return model(key);
  },
});
jest.unstable_mockModule('../config/db.js', () => ({ prisma: prismaProxy, query: jest.fn(async () => ({ rows: [] })), pool: {}, getClient: jest.fn(), default: { prisma: prismaProxy } }));

const sent: Array<{ to: string; message: string }> = [];
const mockSendSms = jest.fn(async (to: string, message: string) => { sent.push({ to, message }); return { success: true }; });
const mockSendEmail = jest.fn(async (to: string, _s: string, html: string) => { sent.push({ to, message: html }); return { success: true }; });
jest.unstable_mockModule('../services/notification.js', () => ({
  sendNotification: jest.fn(async () => ({ channel: 'sms', success: true })),
  sendSms: mockSendSms,
  sendEmail: mockSendEmail,
  default: { sendNotification: jest.fn(), sendSms: mockSendSms, sendEmail: mockSendEmail },
}));

const JWT_SECRET = 'test-secret-do-not-use-in-production-xxxxxxxxxxxxxxxx';
process.env.JWT_SECRET = JWT_SECRET;
process.env.NODE_ENV = 'test';

const logSpy = jest.spyOn(console, 'log').mockImplementation(() => {});
const { default: app } = await import('../app.js');
const { default: request } = await import('supertest');

const patient = { id: 12, nom: 'Mbarga', prenom: 'Aline', telephone: '+237690000001', email: 'aline@example.org' };
let ipSeq = 0;
const freshIp = () => `10.20.${Math.floor(++ipSeq / 250)}.${ipSeq % 250}`;

beforeEach(() => {
  for (const k of Object.keys(overrides)) delete overrides[k];
  sent.length = 0;
  logSpy.mockClear();
  mockSendSms.mockClear();
  mockSendEmail.mockClear();
  overrides['patient.findFirst'] = async (args: unknown) => {
    // Every +2376900000xx number and every @example.org address is Aline's.
    const a = JSON.stringify(args);
    return /\+2376900000\d\d|@example\.org/.test(a) ? { id: patient.id, nom: patient.nom, prenom: patient.prenom } : null;
  };
  overrides['patient.findUnique'] = async () => patient;
});
afterAll(() => logSpy.mockRestore());

const askCode = (contact: string, ip = freshIp()) => request(app).post('/api/portail/request-otp').set('X-Forwarded-For', ip).send({ contact });

let contactSeq = 40;
async function portalToken(): Promise<string> {
  // A new number each time: the portal limits code requests per contact.
  const contact = `+2376900000${++contactSeq}`;
  await askCode(contact);
  const code = sent[0].message.match(/\d{6}/)![0];
  const res = await request(app).post('/api/portail/verify-otp').set('X-Forwarded-For', freshIp()).send({ contact, code });
  return res.body.token as string;
}

const created: unknown[] = [];
const book = (token: string, date_rdv: string) =>
  request(app).post('/api/portail/rdv').set('Authorization', `Bearer ${token}`).send({ medecin_id: 2, service_id: 11, date_rdv, motif: 'Contrôle' });

describe('booking from the portal', () => {
  beforeEach(() => {
    created.length = 0;
    overrides['rendezVous.create'] = async (args: unknown) => { created.push(args); return { id: 99 }; };
  });

  it('books a free future slot for the signed-in patient', async () => {
    const token = await portalToken();
    const res = await book(token, '2030-03-04T10:30');
    expect(res.status).toBe(201);
    expect(created).toHaveLength(1);
    expect(JSON.stringify(created[0])).toContain('"patientId":12');
  });

  it('refuses a slot the doctor already has a patient on', async () => {
    overrides['rendezVous.findFirst'] = async () => ({ id: 7, dateRdv: new Date('2030-03-04T09:30:00Z') });
    const token = await portalToken();
    const res = await book(token, '2030-03-04T10:30');
    expect(res.status).toBe(409);
    expect(res.body.code).toBe('CRENEAU_PRIS');
    expect(created).toHaveLength(0);
  });

  it('answers 409, not 500, when the database rule refuses a simultaneous booking', async () => {
    // Both requests passed the check; the database lets only one write through.
    overrides['rendezVous.create'] = async () => {
      throw Object.assign(new Error('CRENEAU_PRIS: le médecin a déjà le rendez-vous 3 à ce créneau'), { code: 'P2010', meta: { code: '23P01' } });
    };
    const token = await portalToken();
    const res = await book(token, '2030-03-04T10:30');
    expect(res.status).toBe(409);
    expect(res.body.code).toBe('CRENEAU_PRIS');
  });

  it('a database failure that is not a taken slot stays a 500', async () => {
    overrides['rendezVous.create'] = async () => { throw new Error('connection lost'); };
    const token = await portalToken();
    expect((await book(token, '2030-03-04T10:30')).status).toBe(500);
  });

  it('refuses a time in the past', async () => {
    const token = await portalToken();
    const res = await book(token, '2020-01-06T10:30');
    expect(res.status).toBe(400);
    expect(created).toHaveLength(0);
  });

  it('refuses a date that is not a date', async () => {
    const token = await portalToken();
    expect((await book(token, 'demain matin')).status).toBe(400);
    expect(created).toHaveLength(0);
  });
});

describe('booking funnel routes', () => {
  it('refuses a step it does not know, and confirmations from the browser', async () => {
    expect((await request(app).post('/api/portail/funnel').send({ etape: 'inconnu' })).status).toBe(400);
    expect((await request(app).post('/api/portail/funnel').send({ etape: 'confirme' })).status).toBe(400);
    expect((await request(app).post('/api/portail/funnel').send({ etape: 'accueil' })).status).toBe(204);
  });

  it('the report is not public', async () => {
    expect((await request(app).get('/api/portail/funnel')).status).toBe(401);
  });

  it('counting a confirmation does not get in the way of the booking', async () => {
    const token = await portalToken();
    expect((await book(token, '2030-03-04T10:30')).status).toBe(201);
  });
});
