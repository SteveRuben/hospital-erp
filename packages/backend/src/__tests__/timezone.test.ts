/**
 * Hospital time zone. Railway runs in UTC while the pilot hospital is UTC+1:
 * a typed "15:30" appointment was read as 15:30 UTC and shown as 16:30 on
 * staff screens, and "today" ran from 01:00 to 01:00 local time.
 */
import { describe, it, expect } from '@jest/globals';
import { Prisma } from '@prisma/client';

const tz = await import('../config/timezone.js');

describe('hospital zone', () => {
  it('defaults to UTC+1 (Africa/Douala) and governs how the server reads a typed time', () => {
    expect(tz.HOSPITAL_TZ).toBe('Africa/Douala');
    expect(process.env.TZ).toBe('Africa/Douala');
    // The bug: a naive "15:30" must be 15:30 at the hospital, i.e. 14:30 UTC.
    expect(new Date('2026-12-31T15:30').toISOString()).toBe('2026-12-31T14:30:00.000Z');
  });

  it('resolveTimeZone keeps a valid IANA zone and refuses junk', () => {
    expect(tz.resolveTimeZone('Africa/Lubumbashi')).toBe('Africa/Lubumbashi');
    expect(tz.resolveTimeZone('Not/AZone')).toBe('Africa/Douala');
    expect(tz.resolveTimeZone(undefined)).toBe('Africa/Douala');
  });
});

describe('hospital calendar day', () => {
  it('turns over at local midnight, not UTC midnight', () => {
    expect(tz.hospitalToday(new Date('2026-12-31T22:59:00Z'))).toBe('2026-12-31');
    expect(tz.hospitalToday(new Date('2026-12-31T23:30:00Z'))).toBe('2027-01-01');
  });

  it('hospitalDate is the value a date-only column must receive', () => {
    expect(tz.hospitalDate(new Date('2026-12-31T23:30:00Z')).toISOString()).toBe('2027-01-01T00:00:00.000Z');
  });

  it('month bounds do not slip a day', () => {
    expect(tz.lastDayOfMonth(2026, 2)).toBe('2026-02-28');
    expect(tz.lastDayOfMonth(2028, 2)).toBe('2028-02-29');
    expect(tz.firstOfNextMonth(2026, 12)).toBe('2027-01-01');
    expect(tz.firstOfNextMonth(2026, 3)).toBe('2026-04-01');
  });

  it('localDay converts a stored UTC timestamp to the hospital day in SQL', () => {
    const s = tz.localDay(Prisma.sql`r.date_rdv`);
    expect(s.sql).toBe("DATE((r.date_rdv) AT TIME ZONE 'UTC' AT TIME ZONE ?)");
    expect(s.values).toEqual(['Africa/Douala']);
  });
});

