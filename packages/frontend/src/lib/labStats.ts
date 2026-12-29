/**
 * Lab page counters. Money counts only exams already paid at the cash desk
 * (an unpaid exam is not revenue); "awaiting result" is sampled or in
 * analysis; "urgent open" is urgent and not yet validated or sent.
 */
export interface LabStatInput { statut?: string | null; montant?: number | string | null; paye?: boolean | null; priorite?: string | null }

const CLOSED = new Set(['valide', 'transmis']);

export function labStats(exams: LabStatInput[]) {
  let collected = 0, awaitingResult = 0, urgentOpen = 0;
  for (const e of exams) {
    const statut = e.statut ?? 'demande';
    if (e.paye) collected += Number(e.montant) || 0;
    if (statut === 'prelevement' || statut === 'analyse') awaitingResult++;
    if (e.priorite === 'urgent' && !CLOSED.has(statut)) urgentOpen++;
  }
  return { total: exams.length, collected, awaitingResult, urgentOpen };
}
