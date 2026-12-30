import { describe, it, expect, vi } from 'vitest';
vi.mock('../services/api', () => ({ default: {}, getTarifsByCategorie: vi.fn() }));
const { suggestExamCode } = await import('../pages/CatalogueExamens');

describe('suggestExamCode', () => {
  it('folds accents instead of dropping the letter', () => {
    expect(suggestExamCode('Glycémie à jeun')).toBe('EXM-GLY-A-JEU');
  });
  it('empty label gives the bare prefix', () => {
    expect(suggestExamCode('  ')).toBe('EXM-');
  });
});
