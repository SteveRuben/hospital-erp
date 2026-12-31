/**
 * One naming contract for the screens: every JSON response also carries the
 * snake_case name of each camelCase field (dateNaissance → date_naissance).
 *
 * Prisma returns camelCase; the frontend reads snake_case (≈1 800 reads vs
 * a few dozen camelCase). Routes used to add snake_case copies by hand and
 * any field they forgot showed blank or "Invalid Date" on screen.
 *
 * - camelCase names are kept, so existing readers keep working;
 * - a snake_case field a route sets itself is never overwritten;
 * - only plain objects and arrays are walked: Date, Prisma.Decimal, Buffer
 *   and other class instances pass through as they are;
 * - FHIR responses keep the standard's own names.
 */
import type { Request, Response, NextFunction } from 'express';

export const toSnake = (key: string): string =>
  /[A-Z]/.test(key) ? key.replace(/([a-z0-9])([A-Z])/g, '$1_$2').replace(/([A-Z])([A-Z][a-z])/g, '$1_$2').toLowerCase() : key;

const isPlainObject = (v: unknown): v is Record<string, unknown> => {
  if (v === null || typeof v !== 'object') return false;
  const proto = Object.getPrototypeOf(v);
  return proto === Object.prototype || proto === null;
};

export function withSnakeAliases(value: unknown, depth = 0): unknown {
  if (depth > 20) return value; // cycles or pathological nesting: leave as is
  if (Array.isArray(value)) return value.map(v => withSnakeAliases(v, depth + 1));
  if (!isPlainObject(value)) return value;
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(value)) out[k] = withSnakeAliases(v, depth + 1);
  for (const k of Object.keys(value)) {
    const snake = toSnake(k);
    if (snake !== k && !(snake in out)) out[snake] = out[k];
  }
  return out;
}

// FHIR is mounted at /fhir (outside /api); both spellings stay excluded.
const EXCLUDED = [/^\/(api\/)?fhir(\/|$)/];

export function snakeAliases(req: Request, res: Response, next: NextFunction): void {
  if (EXCLUDED.some(re => re.test(req.originalUrl.split('?')[0]))) return next();
  const json = res.json.bind(res);
  res.json = ((body: unknown) => json(withSnakeAliases(body))) as Response['json'];
  next();
}
