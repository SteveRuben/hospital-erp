/**
 * Online booking funnel: how many times each step was reached, per hospital
 * day. Counters only — no visitor, patient, address or device is stored.
 */
import { Prisma } from '@prisma/client';
import { prisma } from '../config/db.js';
import { hospitalToday } from '../config/timezone.js';

/** Steps a browser may report; `confirme` is counted by the server only. */
export const CLIENT_STEPS = ['accueil', 'creneau', 'code_demande'] as const;
export const FUNNEL_STEPS = [...CLIENT_STEPS, 'confirme'] as const;
export type FunnelStep = typeof FUNNEL_STEPS[number];

export async function countFunnel(etape: FunnelStep): Promise<void> {
  await prisma.$executeRaw`
    INSERT INTO portail_funnel (jour, etape, total)
    VALUES (${hospitalToday()}::date, ${etape}, 1)
    ON CONFLICT (jour, etape) DO UPDATE SET total = portail_funnel.total + 1
  `;
}

export interface FunnelDay { jour: string; accueil: number; creneau: number; code_demande: number; confirme: number }

/** The last `days` days, oldest first, every day present (zeros included). */
export async function funnelReport(days = 30): Promise<{ jours: FunnelDay[]; total: Omit<FunnelDay, 'jour'> }> {
  const n = Math.max(1, Math.min(365, Math.floor(days)));
  const today = hospitalToday();
  const [y, m, d] = today.split('-').map(Number);
  const first = new Date(Date.UTC(y, m - 1, d - (n - 1))).toISOString().slice(0, 10);
  const rows = await prisma.$queryRaw<Array<{ jour: Date | string; etape: string; total: number }>>(Prisma.sql`
    SELECT jour, etape, total FROM portail_funnel
    WHERE jour >= ${first}::date AND jour <= ${today}::date
  `);
  const jours: FunnelDay[] = [];
  for (let i = 0; i < n; i++) {
    const jour = new Date(Date.UTC(y, m - 1, d - (n - 1) + i)).toISOString().slice(0, 10);
    jours.push({ jour, accueil: 0, creneau: 0, code_demande: 0, confirme: 0 });
  }
  const byDay = new Map(jours.map(j => [j.jour, j]));
  for (const r of rows) {
    const key = typeof r.jour === 'string' ? r.jour.slice(0, 10) : r.jour.toISOString().slice(0, 10);
    const day = byDay.get(key);
    if (day && (FUNNEL_STEPS as readonly string[]).includes(r.etape)) day[r.etape as FunnelStep] = Number(r.total);
  }
  const total = { accueil: 0, creneau: 0, code_demande: 0, confirme: 0 };
  for (const j of jours) for (const k of FUNNEL_STEPS) total[k] += j[k];
  return { jours, total };
}
