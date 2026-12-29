/**
 * Global rate limit keying. A hospital's workstations usually share one
 * public NAT IP: a per-IP budget made every user see "Trop de requêtes"
 * once a few of them were busy (≈145 requests per reception walkthrough).
 * Authenticated requests are now budgeted per verified user; anything
 * without a valid token (login page, forged tokens) stays per IP.
 */
import { describe, it, expect } from '@jest/globals';
import jwt from 'jsonwebtoken';

const JWT_SECRET = 'test-secret-do-not-use-in-production-xxxxxxxxxxxxxxxx';
process.env.JWT_SECRET = JWT_SECRET;
process.env.NODE_ENV = 'test';

const { default: express } = await import('express');
const { default: request } = await import('supertest');
const { createGlobalRateLimit, GLOBAL_LIMITS } = await import('../middleware/security.js');

const token = (id: number, secret = JWT_SECRET) => jwt.sign(
  { id, username: `u${id}`, role: 'reception' }, secret,
  { algorithm: 'HS256', expiresIn: '8h', issuer: 'hospital-erp', audience: 'hospital-erp-frontend' },
);

function appWith(ipMax: number, userMax: number) {
  const app = express();
  app.use(createGlobalRateLimit({ windowMs: 60_000, ipMax, userMax }));
  app.get('/x', (_req, res) => { res.json({ ok: true }); });
  return app;
}

async function hit(app: ReturnType<typeof appWith>, n: number, bearer?: string): Promise<number[]> {
  const out: number[] = [];
  for (let i = 0; i < n; i++) {
    const r = request(app).get('/x');
    out.push((await (bearer ? r.set('Authorization', `Bearer ${bearer}`) : r)).status);
  }
  return out;
}

describe('global rate limit', () => {
  it('gives each signed-in user their own budget behind one shared IP', async () => {
    const app = appWith(2, 3);
    expect(await hit(app, 4, token(1))).toEqual([200, 200, 200, 429]);
    expect(await hit(app, 3, token(2))).toEqual([200, 200, 200]);
  });

  it('keeps anonymous requests on the per-IP budget', async () => {
    const app = appWith(2, 3);
    expect(await hit(app, 3)).toEqual([200, 200, 429]);
  });

  it('counts a forged token against the IP, not a fresh user bucket', async () => {
    const app = appWith(2, 3);
    expect(await hit(app, 1)).toEqual([200]);
    expect(await hit(app, 2, token(99, 'not-the-secret-xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx'))).toEqual([200, 429]);
  });

  it('defaults: 500 per IP, 1000 per user, per 15 minutes', () => {
    expect(GLOBAL_LIMITS).toEqual({ windowMs: 15 * 60 * 1000, ipMax: 500, userMax: 1000 });
  });
});
