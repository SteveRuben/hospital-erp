/**
 * Live connection (Socket.IO) sign-in, OWASP A07. Before this it only
 * checked the token signature: a signed-out, suspended or deleted user (whose
 * sessions had been ended) kept receiving chat messages and notifications in
 * real time until the token expired, and a token past the 24h API limit
 * still connected.
 */
import { describe, it, expect, beforeEach, jest } from '@jest/globals';
import jwt from 'jsonwebtoken';

const mockBlacklisted = jest.fn(async (_t: string) => false);
const mockExpired = jest.fn(async (_id: number, _iat?: number) => false);
jest.unstable_mockModule('./../services/session.js', () => ({
  isTokenBlacklisted: mockBlacklisted,
  isSessionExpired: mockExpired,
  default: {},
}));

const SECRET = 'test-secret-do-not-use-in-production-xxxxxxxxxxxxxxxx';
process.env.JWT_SECRET = SECRET;
const { verifySocketToken } = await import('../services/realtime.js');

const sign = (payload: object, opts: jwt.SignOptions = {}) =>
  jwt.sign({ id: 7, username: 'inf1', role: 'infirmier', ...payload }, SECRET, { algorithm: 'HS256', expiresIn: '1h', ...opts });

beforeEach(() => { mockBlacklisted.mockReset().mockResolvedValue(false); mockExpired.mockReset().mockResolvedValue(false); });

describe('verifySocketToken', () => {
  it('accepts a valid staff token', async () => {
    expect(await verifySocketToken(sign({}))).toBe(7);
  });
  it('refuses a token whose session was ended (suspension, sign-out everywhere, role change)', async () => {
    mockExpired.mockResolvedValue(true);
    expect(await verifySocketToken(sign({}))).toBeNull();
    expect(mockExpired.mock.calls[0][1]).toEqual(expect.any(Number));
  });
  it('refuses a token that was signed out', async () => {
    mockBlacklisted.mockResolvedValue(true);
    expect(await verifySocketToken(sign({}))).toBeNull();
  });
  it('refuses a token older than 24 hours, like the API', async () => {
    const old = sign({ iat: Math.floor(Date.now() / 1000) - 25 * 3600 }, { expiresIn: '48h' });
    expect(await verifySocketToken(old)).toBeNull();
  });
  it('refuses a token that must first change its password', async () => {
    expect(await verifySocketToken(sign({ mcp: true }))).toBeNull();
  });
  it('refuses a token without a role', async () => {
    expect(await verifySocketToken(jwt.sign({ id: 7 }, SECRET, { algorithm: 'HS256' }))).toBeNull();
  });
  it('refuses a token signed with another key or algorithm', async () => {
    expect(await verifySocketToken(jwt.sign({ id: 7, username: 'x', role: 'admin' }, 'other', { algorithm: 'HS256' }))).toBeNull();
    expect(await verifySocketToken(jwt.sign({ id: 7, username: 'x', role: 'admin' }, SECRET, { algorithm: 'HS512' }))).toBeNull();
  });
});

describe('socketOriginAllowed (cookie-authenticated sockets)', () => {
  it('accepts our own host and FRONTEND_URL, refuses other sites and a missing origin', async () => {
    const { socketOriginAllowed } = await import('../services/realtime.js');
    expect(socketOriginAllowed('https://erp.example.org', 'erp.example.org')).toBe(true);
    expect(socketOriginAllowed('http://localhost:3000', 'localhost:5000')).toBe(true);
    expect(socketOriginAllowed('https://evil.example', 'erp.example.org')).toBe(false);
    expect(socketOriginAllowed(undefined, 'erp.example.org')).toBe(false);
  });
});
