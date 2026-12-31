import { describe, it, expect } from 'vitest';
import { rdvCounts } from '../lib/rdvCounts';

const today = '2026-12-29';
const rdv = (date_rdv: string, statut = 'planifie') => ({ date_rdv, statut });

describe('appointment counters', () => {
  it('counts an appointment later today as today, not as upcoming', () => {
    const c = rdvCounts([rdv('2026-12-29T15:30:00.000Z')], today);
    expect(c.today).toBe(1);
    expect(c.upcoming).toBe(0);
  });
  it('counts tomorrow as upcoming and ignores past days', () => {
    const c = rdvCounts([rdv('2026-12-30T08:00:00.000Z'), rdv('2026-12-28T08:00:00.000Z')], today);
    expect(c).toEqual({ today: 0, confirmed: 0, inProgress: 0, upcoming: 1 });
  });
  it("splits today's appointments by status", () => {
    const c = rdvCounts([rdv('2026-12-29T09:00', 'confirme'), rdv('2026-12-29T10:00', 'en_cours'), rdv('2026-12-29T11:00', 'confirme')], today);
    expect(c).toEqual({ today: 3, confirmed: 2, inProgress: 1, upcoming: 0 });
  });
  it('an appointment at 00:30 hospital time counts on its hospital day', () => {
    // 23:30 UTC on the 28th = 00:30 on the 29th at the hospital.
    expect(rdvCounts([rdv('2026-12-28T23:30:00.000Z')], today).today).toBe(1);
  });
});
