import { describe, it, expect } from 'vitest';
import { labStats } from '../lib/labStats';

const ex = (statut: string, montant: number | null, paye: boolean, priorite = 'normal') => ({ statut, montant, paye, priorite });

describe('labStats', () => {
  it('counts only paid exams as collected money', () => {
    const s = labStats([ex('a_payer', 2500, false), ex('prelevement', 3000, true), ex('valide', '1500' as unknown as number, true)]);
    expect(s.collected).toBe(4500);
  });

  it('counts exams waiting for a result (sampled or in analysis)', () => {
    const s = labStats([ex('prelevement', null, false), ex('analyse', null, false), ex('resultat', null, false), ex('demande', null, false)]);
    expect(s.awaitingResult).toBe(2);
  });

  it('counts urgent exams not yet validated', () => {
    const s = labStats([ex('analyse', null, false, 'urgent'), ex('valide', null, false, 'urgent'), ex('transmis', null, false, 'urgent'), ex('demande', null, false, 'prioritaire')]);
    expect(s.urgentOpen).toBe(1);
    expect(s.total).toBe(4);
  });
});
