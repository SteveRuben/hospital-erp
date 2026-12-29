import { describe, it, expect } from 'vitest';
import { localISODate } from '../lib/localDate';

describe('localISODate', () => {
  it('uses the local calendar day, not the UTC one', () => {
    // 00:30 local on 30 Dec: in any zone east of UTC this is still 29 Dec in UTC.
    expect(localISODate(new Date(2026, 11, 30, 0, 30))).toBe('2026-12-30');
  });
  it('pads month and day', () => {
    expect(localISODate(new Date(2027, 0, 5, 12))).toBe('2027-01-05');
  });
});
