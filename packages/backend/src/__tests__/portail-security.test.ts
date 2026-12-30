/**
 * Patient portal (OWASP A01/A02/A04/A07/A09). Before this:
 * - asking for a code answered "no patient with this contact" or the
 *   patient's full name, so any phone number could be checked against the
 *   patient list;
 * - the one-time code was written to the server log, in production too, and
 *   never sent to the patient;
 * - asking for codes had no limit;
 * - portal tokens were signed with the staff key.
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

describe('asking for a code reveals nothing about who is a patient', () => {
  it('answers a known and an unknown contact the same way', async () => {
    const known = await askCode('+237690000010');
    const unknown = await askCode('+237699999999');
    expect(known.status).toBe(200);
    expect(unknown.status).toBe(200);
    expect(unknown.body).toEqual(known.body);
    expect(JSON.stringify(known.body)).not.toMatch(/Aline|Mbarga/);
  });
});

describe('the code goes to the patient, not to the log', () => {
  it('sends the code by SMS to the phone number', async () => {
    await askCode('+237690000011');
    expect(mockSendSms).toHaveBeenCalledTimes(1);
    expect(sent[0].to).toBe('+237690000011');
    expect(sent[0].message).toMatch(/\d{6}/);
  });

  it('sends the code by email to an email address', async () => {
    await askCode('mail1@example.org');
    expect(mockSendEmail).toHaveBeenCalledTimes(1);
    expect(sent[0].to).toBe('mail1@example.org');
  });

  it('never writes the code to the console', async () => {
    await askCode('+237690000012');
    const code = sent[0].message.match(/\d{6}/)![0];
    const logged = logSpy.mock.calls.map(c => c.join(' ')).join('\n');
    expect(logged).not.toContain(code);
  });

  it('sends nothing for an unknown contact', async () => {
    await askCode('+237699999999');
    expect(mockSendSms).not.toHaveBeenCalled();
    expect(mockSendEmail).not.toHaveBeenCalled();
  });
});

describe('asking for codes is limited', () => {
  it('refuses a 4th code for the same contact within 15 minutes, from any address', async () => {
    const contact = '+237690000077';
    for (let i = 0; i < 3; i++) expect((await askCode(contact)).status).toBe(200);
    expect((await askCode(contact)).status).toBe(429);
  });

  it('refuses a 6th request from one address within 15 minutes', async () => {
    const ip = '10.99.0.1';
    for (let i = 0; i < 5; i++) expect((await askCode(`+23769100000${i}`, ip)).status).toBe(200);
    expect((await askCode('+237691000009', ip)).status).toBe(429);
  });
});

describe('portal tokens use their own key', () => {
  it('signs in with the code that was sent', async () => {
    const contact = '+237690000013';
    await askCode(contact);
    const code = sent[0].message.match(/\d{6}/)![0];
    const res = await request(app).post('/api/portail/verify-otp').set('X-Forwarded-For', freshIp()).send({ contact, code });
    expect(res.status).toBe(200);
    expect(res.body.patient.prenom).toBe('Aline');
    const mine = await request(app).get('/api/portail/mes-rdv').set('Authorization', `Bearer ${res.body.token}`);
    expect(mine.status).toBe(200);
  });

  it('refuses a portal token signed with the staff key', async () => {
    const forged = jwt.sign({ patientId: 12, type: 'portal' }, JWT_SECRET, { algorithm: 'HS256', expiresIn: '1h', issuer: 'hospital-erp' });
    expect((await request(app).get('/api/portail/mes-rdv').set('Authorization', `Bearer ${forged}`)).status).toBe(401);
  });

  it('a portal token does not open the staff API', async () => {
    await askCode('mail2@example.org');
    const code = sent[0].message.match(/\d{6}/)![0];
    const { body } = await request(app).post('/api/portail/verify-otp').set('X-Forwarded-For', freshIp()).send({ contact: 'mail2@example.org', code });
    expect((await request(app).get('/api/patients').set('Authorization', `Bearer ${body.token}`)).status).toBe(401);
  });
});

describe('open slots', () => {
  it('are written HH:MM, so a morning slot makes a valid date-time', async () => {
    const res = await request(app).get('/api/portail/creneaux').query({ date: '2027-01-05' });
    expect(res.status).toBe(200);
    expect(res.body[0]).toBe('08:00');
    for (const s of res.body) expect(s).toMatch(/^\d{2}:\d{2}$/);
  });
});
