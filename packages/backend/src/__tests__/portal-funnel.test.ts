/**
 * Online booking funnel: counters per day and step, no personal data.
 */
import { describe, it, expect, beforeEach, jest } from '@jest/globals';

const executed: string[] = [];
let rows: Array<{ jour: Date; etape: string; total: number }> = [];
const prisma: Record<string, unknown> = {
  $executeRaw: async (strings: TemplateStringsArray, ...values: unknown[]) => { executed.push(strings.join('?') + JSON.stringify(values)); return 1; },
  $queryRaw: async () => rows,
};
jest.unstable_mockModule('../config/db.js', () => ({ prisma, default: { prisma } }));

const { countFunnel, funnelReport, CLIENT_STEPS } = await import('../services/portal-funnel.js');
const { hospitalToday } = await import('../config/timezone.js');

beforeEach(() => { executed.length = 0; rows = []; });

describe('funnel', () => {
  it('a browser may report visits, slot picks and code requests, not confirmations', () => {
    expect([...CLIENT_STEPS]).toEqual(['accueil', 'creneau', 'code_demande']);
  });

  it('counting adds one to the day and step, and stores nothing else', async () => {
    await countFunnel('creneau');
    expect(executed).toHaveLength(1);
    expect(executed[0]).toContain('ON CONFLICT (jour, etape) DO UPDATE SET total = portail_funnel.total + 1');
    expect(executed[0]).toContain(JSON.stringify([hospitalToday(), 'creneau']).slice(1, -1));
  });

  it('the report has every day, zeros included, and totals', async () => {
    const today = hospitalToday();
    rows = [
      { jour: new Date(`${today}T00:00:00Z`), etape: 'accueil', total: 40 },
      { jour: new Date(`${today}T00:00:00Z`), etape: 'confirme', total: 3 },
      { jour: new Date(`${today}T00:00:00Z`), etape: 'inconnu', total: 9 },
    ];
    const report = await funnelReport(7);
    expect(report.jours).toHaveLength(7);
    expect(report.jours[6]).toEqual({ jour: today, accueil: 40, creneau: 0, code_demande: 0, confirme: 3 });
    expect(report.jours[0].accueil).toBe(0);
    expect(report.total).toEqual({ accueil: 40, creneau: 0, code_demande: 0, confirme: 3 });
  });
});
