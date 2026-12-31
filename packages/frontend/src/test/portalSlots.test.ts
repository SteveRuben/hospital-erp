import { describe, it, expect } from 'vitest';
import { slotDateTime, openSlots } from '../lib/portalSlots';

describe('portal slots', () => {
  it('builds a valid local date-time for a morning slot sent without a leading zero', () => {
    expect(slotDateTime('2027-01-05', '8:30')).toBe('2027-01-05T08:30:00');
    expect(Number.isNaN(new Date(slotDateTime('2027-01-05', '8:30')).getTime())).toBe(false);
    expect(slotDateTime('2027-01-05', '14:00')).toBe('2027-01-05T14:00:00');
  });

  it('drops slots already past at the hospital when the date is today', () => {
    const now = new Date('2027-01-05T09:10:00.000Z'); // 10:10 at the hospital
    expect(openSlots(['9:30', '10:00', '10:30', '11:00'], '2027-01-05', now)).toEqual(['10:30', '11:00']);
  });

  it('keeps every slot on a later day', () => {
    const now = new Date('2027-01-05T15:00:00.000Z');
    expect(openSlots(['8:00', '16:30'], '2027-01-06', now)).toEqual(['8:00', '16:30']);
  });
});
