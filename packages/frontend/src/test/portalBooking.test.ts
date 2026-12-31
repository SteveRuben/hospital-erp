import { describe, it, expect, vi, beforeEach } from 'vitest';

const post = vi.fn(async () => ({}));
vi.mock('../services/api', () => ({ default: { post } }));

const { parseBookingLink, bookingLink, reportFunnel } = await import('../lib/portalBooking');

const memory = () => { const m = new Map<string, string>(); return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => { m.set(k, v); } }; };

beforeEach(() => post.mockClear());

describe('booking links', () => {
  it('a front-page link preselects the slot', () => {
    expect(parseBookingLink('?service=11&date=2031-03-03&heure=08:30&medecin=2'))
      .toEqual({ service_id: '11', date: '2031-03-03', time: '08:30', medecin_id: '2', motif: '' });
  });

  it('drops anything malformed instead of trusting it', () => {
    expect(parseBookingLink('?service=1;DROP&date=demain&heure=8h&medecin=-3'))
      .toEqual({ service_id: '', date: '', time: '', medecin_id: '', motif: '' });
  });

  it('round-trips', () => {
    const link = bookingLink({ service_id: 12, date: '2031-03-03', heure: '10:00', medecin_id: 3 });
    expect(link).toBe('/portail?service=12&date=2031-03-03&heure=10%3A00&medecin=3');
    expect(parseBookingLink(link.slice('/portail'.length))).toMatchObject({ service_id: '12', time: '10:00', medecin_id: '3' });
  });
});

describe('funnel', () => {
  it('counts each step once per visit', () => {
    const s = memory();
    reportFunnel('accueil', s);
    reportFunnel('accueil', s);
    reportFunnel('creneau', s);
    expect(post.mock.calls).toEqual([['/portail/funnel', { etape: 'accueil' }], ['/portail/funnel', { etape: 'creneau' }]]);
  });

  it('a failing counter never throws at the patient', () => {
    post.mockRejectedValueOnce(new Error('offline'));
    expect(() => reportFunnel('code_demande', memory())).not.toThrow();
  });
});
