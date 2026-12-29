/**
 * Counters at the top of the appointments page. A day is the date part of
 * date_rdv (YYYY-MM-DD); "upcoming" means a later day, so an appointment
 * this afternoon counts once, under today.
 */
export interface RdvCounts { today: number; confirmed: number; inProgress: number; upcoming: number }

export function rdvCounts(rdvs: Array<{ date_rdv: string; statut: string }>, today: string): RdvCounts {
  const day = (r: { date_rdv: string }) => String(r.date_rdv).slice(0, 10);
  const todays = rdvs.filter((r) => day(r) === today);
  return {
    today: todays.length,
    confirmed: todays.filter((r) => r.statut === 'confirme').length,
    inProgress: todays.filter((r) => r.statut === 'en_cours').length,
    upcoming: rdvs.filter((r) => day(r) > today).length,
  };
}
