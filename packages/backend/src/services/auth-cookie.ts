/**
 * Staff session cookie (OWASP A07/A05).
 *
 * The JWT lives in an httpOnly cookie so page scripts cannot read it: an
 * injected script can no longer copy the session elsewhere. SameSite=Strict
 * keeps other sites from sending it; cookie-authenticated writes also need
 * X-Requested-With (see middleware/auth.ts), which a cross-site form cannot
 * set. The frontend is served by this backend, so the cookie is first-party.
 *
 * In production the name carries the __Host- prefix: the browser then only
 * accepts it over HTTPS, for Path=/ and without a Domain, so a sibling
 * subdomain cannot plant or override it. Plain HTTP in development cannot use
 * that prefix.
 */
import type { Request, Response } from 'express';

const isProd = process.env.NODE_ENV === 'production';
export const SESSION_COOKIE = isProd ? '__Host-erp_session' : 'erp_session';
/** Same lifetime as the JWT (generateToken: 8h). */
const MAX_AGE_MS = 8 * 60 * 60 * 1000;

export function setSessionCookie(res: Response, token: string): void {
  res.cookie(SESSION_COOKIE, token, { httpOnly: true, secure: isProd, sameSite: 'strict', path: '/', maxAge: MAX_AGE_MS });
}

export function clearSessionCookie(res: Response): void {
  res.clearCookie(SESSION_COOKIE, { httpOnly: true, secure: isProd, sameSite: 'strict', path: '/' });
}

/** The session token in a raw Cookie header, if any. */
export function tokenFromCookieHeader(header: string | undefined): string | undefined {
  if (!header) return undefined;
  for (const part of header.split(';')) {
    const i = part.indexOf('=');
    if (i < 0) continue;
    if (part.slice(0, i).trim() === SESSION_COOKIE) {
      const v = part.slice(i + 1).trim();
      try { return decodeURIComponent(v) || undefined; } catch { return undefined; }
    }
  }
  return undefined;
}

/**
 * A non-browser client asks for the token in the response body with
 * X-Auth-Mode: bearer (or is already using a bearer token). Browsers never
 * get it: they only hold the cookie.
 */
export function wantsBearer(req: Request): boolean {
  return req.headers['x-auth-mode'] === 'bearer' || (req.headers.authorization ?? '').startsWith('Bearer ');
}
