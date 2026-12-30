import { describe, it, expect } from 'vitest';
import { lastMonths, pivotTable } from '../lib/reports';

describe('lastMonths', () => {
  it('lists the 12 months up to the current one, with 0 for months without rows', () => {
    const rows = [{ mois: '2026-03', total: 500 }, { mois: '2026-12', total: 200 }];
    const out = lastMonths(rows, new Date(2026, 11, 30));
    expect(out).toHaveLength(12);
    expect(out[0]).toEqual({ mois: '2026-01', total: 0 });
    expect(out[2]).toEqual({ mois: '2026-03', total: 500 });
    expect(out[11]).toEqual({ mois: '2026-12', total: 200 });
  });
  it('crosses the year boundary', () => {
    const out = lastMonths([], new Date(2027, 1, 3));
    expect(out[0].mois).toBe('2026-03');
    expect(out[11].mois).toBe('2027-02');
  });
});

describe('pivotTable', () => {
  const rows = [
    { period: '2026-11', col: 'b', label: 'Biologie', value: 2 },
    { period: '2026-12', col: 'a', label: 'Accueil', value: 5 },
    { period: '2026-12', col: 'b', label: 'Biologie', value: 1 },
  ];
  it('puts the latest period first and columns in label order', () => {
    const p = pivotTable(rows);
    expect(p.periods).toEqual(['2026-12', '2026-11']);
    expect(p.columns.map(c => c.label)).toEqual(['Accueil', 'Biologie']);
  });
  it('gives cells, row and column totals, and the largest cell', () => {
    const p = pivotTable(rows);
    expect(p.cell('2026-11', 'a')).toBe(0);
    expect(p.cell('2026-12', 'a')).toBe(5);
    expect(p.rowTotal('2026-12')).toBe(6);
    expect(p.colTotal('b')).toBe(3);
    expect(p.total).toBe(8);
    expect(p.max).toBe(5);
  });
});
