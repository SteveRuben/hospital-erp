/**
 * Hospital time zone — the reference for every wall-clock time.
 *
 * Each hospital has its own deployment (docs/ARCHITECTURE_MULTI_HOPITAL.md),
 * so one zone per process is enough. Railway runs in UTC; the pilot is UTC+1.
 * Without this, a typed "15:30" appointment was read as 15:30 UTC (16:30 on
 * staff screens) and "today" ran from 01:00 to 01:00 local time.
 *
 * Importing this module sets process.env.TZ, so Node reads naive date-times
 * ("2026-12-31T15:30"), getHours(), getDay() and local midnights in hospital
 * time. It must be the first import of the entry points (app.ts, index.ts).
 *
 * Storage is unchanged: timestamp columns hold UTC (Prisma writes UTC). The
 * database session stays in UTC on purpose — DEFAULT now() on those columns
 * must keep writing UTC — so SQL converts explicitly with localDay().
 *
 * Override with HOSPITAL_TZ (IANA name, e.g. Africa/Lubumbashi for UTC+2).
 */
import { Prisma } from '@prisma/client';

const DEFAULT_TZ = 'Africa/Douala'; // UTC+1, no daylight saving (central Africa)

export function resolveTimeZone(candidate: string | undefined): string {
  if (!candidate) return DEFAULT_TZ;
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: candidate });
    return candidate;
  } catch {
    console.warn(`[TIMEZONE] HOSPITAL_TZ="${candidate}" is not a valid IANA zone — using ${DEFAULT_TZ}`);
    return DEFAULT_TZ;
  }
}

export const HOSPITAL_TZ = resolveTimeZone(process.env.HOSPITAL_TZ);
process.env.TZ = HOSPITAL_TZ;

const dayFormat = new Intl.DateTimeFormat('en-CA', { timeZone: HOSPITAL_TZ, year: 'numeric', month: '2-digit', day: '2-digit' });

/** YYYY-MM-DD of the hospital's calendar day. */
export function hospitalToday(now: Date = new Date()): string {
  return dayFormat.format(now);
}

/** The hospital's calendar day as a date-only column value (UTC midnight). */
export function hospitalDate(now: Date = new Date()): Date {
  return new Date(`${hospitalToday(now)}T00:00:00.000Z`);
}

const iso = (y: number, m: number, d: number) => new Date(Date.UTC(y, m - 1, d)).toISOString().slice(0, 10);
/** YYYY-MM-DD of the last day of the month (month 1-12). */
export const lastDayOfMonth = (year: number, month: number): string => iso(year, month + 1, 0);
/** YYYY-MM-DD of the first day of the following month (month 1-12). */
export const firstOfNextMonth = (year: number, month: number): string => iso(year, month + 1, 1);

/** SQL: hospital calendar day of a UTC timestamp column. */
export const localDay = (column: Prisma.Sql): Prisma.Sql =>
  Prisma.sql`DATE((${column}) AT TIME ZONE 'UTC' AT TIME ZONE ${HOSPITAL_TZ})`;

/** SQL: a UTC timestamp column as hospital wall-clock time (for DATE_TRUNC buckets). */
export const localTimestamp = (column: Prisma.Sql): Prisma.Sql =>
  Prisma.sql`((${column}) AT TIME ZONE 'UTC' AT TIME ZONE ${HOSPITAL_TZ})`;
