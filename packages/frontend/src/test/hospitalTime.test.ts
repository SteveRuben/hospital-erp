import { describe, it, expect, afterEach } from 'vitest';
import { inTz, hospitalDay, hospitalWallTime, setHospitalTimeZone, hospitalTimeZone } from '../lib/hospitalTime';

afterEach(() => setHospitalTimeZone('Africa/Douala'));

describe('hospital time zone (UTC+1 by default)', () => {
  it('shows a stored time in hospital time, whatever the device zone', () => {
    // Stored 14:30 UTC = 15:30 at the hospital.
    const shown = new Date('2026-12-31T14:30:00.000Z').toLocaleTimeString('fr-FR', inTz({ hour: '2-digit', minute: '2-digit' }));
    expect(shown).toBe('15:30');
  });

  it('keeps the caller options', () => {
    expect(inTz({ weekday: 'long' })).toEqual({ weekday: 'long', timeZone: 'Africa/Douala' });
    expect(inTz()).toEqual({ timeZone: 'Africa/Douala' });
  });

  it('the hospital day turns at local midnight', () => {
    expect(hospitalDay('2026-12-31T22:59:00.000Z')).toBe('2026-12-31');
    expect(hospitalDay(new Date('2026-12-31T23:30:00.000Z'))).toBe('2027-01-01');
  });

  it('a wall-clock time at the hospital maps to the right instant', () => {
    expect(hospitalWallTime('2027-01-05', '08:30').toISOString()).toBe('2027-01-05T07:30:00.000Z');
  });

  it('follows the zone the server announces, and ignores junk', () => {
    setHospitalTimeZone('Africa/Lubumbashi');
    expect(hospitalTimeZone()).toBe('Africa/Lubumbashi');
    expect(hospitalWallTime('2027-01-05', '08:30').toISOString()).toBe('2027-01-05T06:30:00.000Z');
    setHospitalTimeZone('Not/AZone');
    expect(hospitalTimeZone()).toBe('Africa/Lubumbashi');
  });
});
