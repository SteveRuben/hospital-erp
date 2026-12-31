import api from '../services/api';

/** A slot chosen online: who takes it, when. */
export interface PickedSlot { service_id: string; date: string; time: string; medecin_id: string; motif: string }
export const EMPTY_PICK: PickedSlot = { service_id: '', date: '', time: '', medecin_id: '', motif: '' };

/** What the public slot endpoints return. */
export interface OpenSlot { heure: string; medecin_id: number | null; medecin_nom: string | null; medecin_prenom: string | null; specialite: string | null }
export interface NextSlot extends OpenSlot { date: string }

/**
 * A booking link from the front page or a search result:
 * /portail?service=11&date=2031-03-03&heure=08:30&medecin=2.
 * Anything malformed is dropped rather than trusted.
 */
export function parseBookingLink(search: string): PickedSlot {
  const q = new URLSearchParams(search);
  const id = (v: string | null) => (v && /^\d+$/.test(v) ? v : '');
  const date = q.get('date') ?? '';
  const time = q.get('heure') ?? '';
  return {
    service_id: id(q.get('service')),
    date: /^\d{4}-\d{2}-\d{2}$/.test(date) ? date : '',
    time: /^\d{2}:\d{2}$/.test(time) ? time : '',
    medecin_id: id(q.get('medecin')),
    motif: '',
  };
}

export function bookingLink(slot: { service_id?: string | number | null; date: string; heure: string; medecin_id?: number | null }): string {
  const q = new URLSearchParams();
  if (slot.service_id) q.set('service', String(slot.service_id));
  q.set('date', slot.date);
  q.set('heure', slot.heure);
  if (slot.medecin_id) q.set('medecin', String(slot.medecin_id));
  return `/portail?${q.toString()}`;
}

export type FunnelStep = 'accueil' | 'creneau' | 'code_demande';

/**
 * Counts a booking step for the hospital's funnel, once per visit (a reload
 * or a back-and-forth does not count twice). Counters only: nothing about the
 * visitor is sent. Never gets in the way of the patient.
 */
export function reportFunnel(step: FunnelStep, storage: Pick<Storage, 'getItem' | 'setItem'> | null = safeSession()): void {
  const key = `funnel:${step}`;
  try {
    if (storage?.getItem(key)) return;
    storage?.setItem(key, '1');
  } catch { /* private mode: count anyway */ }
  api.post('/portail/funnel', { etape: step }).catch(() => {});
}

function safeSession(): Storage | null {
  try { return typeof sessionStorage === 'undefined' ? null : sessionStorage; } catch { return null; }
}
