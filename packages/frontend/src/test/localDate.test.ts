import { describe, it, expect } from 'vitest';
import { localISODate } from '../lib/localDate';

describe('localISODate', () => {
  it("uses the hospital's calendar day, not the UTC one nor the device's", () => {
    // 23:30 UTC on 29 Dec = 00:30 on 30 Dec at the hospital (UTC+1).
    expect(localISODate(new Date('2026-12-29T23:30:00.000Z'))).toBe('2026-12-30');
  });
  it('pads month and day', () => {
    expect(localISODate(new Date('2027-01-05T12:00:00.000Z'))).toBe('2027-01-05');
  });
});
