/** Report helpers (Rapports page). */

export type MonthRow = { mois: string; total: number };

const monthKey = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;

/** The 12 months ending with the current one, oldest first. Months without
 *  a row get 0: the chart used to skip them, which hid the gaps. */
export function lastMonths(rows: MonthRow[], now: Date = new Date()): MonthRow[] {
  const byMonth = new Map(rows.map(r => [r.mois, Number(r.total) || 0]));
  const out: MonthRow[] = [];
  for (let i = 11; i >= 0; i--) {
    const k = monthKey(new Date(now.getFullYear(), now.getMonth() - i, 1));
    out.push({ mois: k, total: byMonth.get(k) ?? 0 });
  }
  return out;
}

export type PivotRow = { period: string; col: string | number; label: string; value: number };

/** Rows = periods (latest first), columns sorted by label. */
export function pivotTable(rows: PivotRow[]) {
  const periods = Array.from(new Set(rows.map(r => r.period))).sort((a, b) => b.localeCompare(a));
  const columns = Array.from(new Map(rows.map(r => [String(r.col), r.label ?? ''])).entries())
    .map(([key, label]) => ({ key, label }))
    .sort((a, b) => a.label.localeCompare(b.label));
  const grid = new Map<string, number>();
  const byRow = new Map<string, number>();
  const byCol = new Map<string, number>();
  for (const r of rows) {
    const c = String(r.col);
    grid.set(`${r.period}|${c}`, (grid.get(`${r.period}|${c}`) ?? 0) + r.value);
    byRow.set(r.period, (byRow.get(r.period) ?? 0) + r.value);
    byCol.set(c, (byCol.get(c) ?? 0) + r.value);
  }
  return {
    periods,
    columns,
    cell: (period: string, col: string | number) => grid.get(`${period}|${String(col)}`) ?? 0,
    rowTotal: (period: string) => byRow.get(period) ?? 0,
    colTotal: (col: string | number) => byCol.get(String(col)) ?? 0,
    total: rows.reduce((a, r) => a + r.value, 0),
    max: Math.max(1, ...rows.map(r => r.value)),
  };
}
