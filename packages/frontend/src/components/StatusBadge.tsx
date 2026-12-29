import type { ReactNode } from 'react';

/**
 * One status vocabulary for every page (queue, parcours, lab, invoices):
 * the same state always gets the same colour. Colours come from the
 * --status-* tokens in index.css; each pair passes WCAG AA.
 */
export type StatusTone = 'urgent' | 'waiting' | 'progress' | 'done' | 'cancelled' | 'neutral';

export function StatusBadge({ tone, children }: { tone: StatusTone; children: ReactNode }) {
  return <span className={`status-badge status-${tone}`}>{children}</span>;
}

export default StatusBadge;
