/**
 * Free slots offered to patients online (portal and front page).
 *
 * Every slot belongs to a doctor who works at that time and has no
 * appointment then, so a booking made from it is protected by the
 * double-booking rule. Before, the portal offered every half hour from 08:00
 * to 17:00 whatever the doctors' hours, and booked without a doctor.
 *
 * A hospital where no doctor has published hours keeps the old behaviour:
 * generic half hours, no doctor attached.
 */
import { Prisma } from '@prisma/client';
import { prisma } from '../config/db.js';
import { localDay, hospitalToday } from '../config/timezone.js';
import { listFreeSlots } from './medecin-availability.js';

export interface OpenSlot {
  heure: string; // HH:MM, hospital time
  medecin_id: number | null;
  medecin_nom: string | null;
  medecin_prenom: string | null;
  specialite: string | null;
}

const nowHHMM = (): string => {
  const n = new Date();
  return `${String(n.getHours()).padStart(2, '0')}:${String(n.getMinutes()).padStart(2, '0')}`;
};

/** The old offer: every half hour 08:00–17:00 not already taken in the service. */
export async function genericSlots(date: string, serviceId?: number): Promise<string[]> {
  const serviceFilter = serviceId ? Prisma.sql`AND service_id = ${serviceId}` : Prisma.empty;
  const existing = await prisma.$queryRaw<Array<{ date_rdv: Date }>>`
    SELECT date_rdv FROM rendez_vous
    WHERE ${localDay(Prisma.sql`date_rdv`)} = ${date}::date
      AND statut NOT IN ('annule', 'absent')
      ${serviceFilter}
  `;
  const taken = new Set(existing.map(r => {
    const d = new Date(r.date_rdv);
    return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  }));
  const slots: string[] = [];
  for (let h = 8; h < 17; h++) {
    for (const m of ['00', '30']) {
      const slot = `${String(h).padStart(2, '0')}:${m}`;
      if (!taken.has(slot)) slots.push(slot);
    }
  }
  return slots;
}

/** Free times of one day, each with the doctor who takes it. */
export async function openSlotsForDay(date: string, serviceId?: number): Promise<OpenSlot[]> {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return [];
  const today = hospitalToday();
  if (date < today) return [];
  const notPast = (h: string) => date !== today || h > nowHHMM();

  const doctors = await prisma.user.findMany({
    where: { role: 'medecin', suspended: false },
    select: { id: true, nom: true, prenom: true, specialite: true, serviceId: true },
    orderBy: [{ nom: 'asc' }, { id: 'asc' }],
  });
  const withHours = doctors.length === 0 ? [] : await prisma.medecinDisponibilite.findMany({
    where: { medecinUserId: { in: doctors.map(d => d.id) } },
    select: { medecinUserId: true },
    distinct: ['medecinUserId'],
  });

  if (withHours.length === 0) {
    // No doctor of the hospital has published hours: generic half hours, no doctor.
    return (await genericSlots(date, serviceId)).filter(notPast)
      .map(heure => ({ heure, medecin_id: null, medecin_nom: null, medecin_prenom: null, specialite: null }));
  }

  // A chosen service: its own doctors, and doctors not assigned to any service
  // (they see everyone). Never generic times here: those have no doctor, so
  // no protection against double booking.
  const scheduled = doctors.filter(d => withHours.some(w => w.medecinUserId === d.id)
    && (!serviceId || d.serviceId === serviceId || d.serviceId == null));
  const free = await Promise.all(scheduled.map(async d => ({ d, slots: await listFreeSlots(d.id, date) })));
  // The least busy doctor of the day takes a time first: bookings spread out.
  free.sort((a, b) => b.slots.length - a.slots.length);
  const byTime = new Map<string, OpenSlot>();
  for (const { d, slots } of free) {
    for (const heure of slots) {
      if (byTime.has(heure) || !notPast(heure)) continue;
      byTime.set(heure, { heure, medecin_id: d.id, medecin_nom: d.nom, medecin_prenom: d.prenom, specialite: d.specialite });
    }
  }
  return [...byTime.values()].sort((a, b) => a.heure.localeCompare(b.heure));
}

const addDays = (date: string, n: number): string => {
  const [y, m, d] = date.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
};

const cache = new Map<string, { at: number; value: (OpenSlot & { date: string }) | null }>();
const CACHE_MS = 60_000;

/** The first free slot within `days` days, or null. Cached a minute (front page). */
export async function nextOpenSlot(serviceId?: number, days = 14): Promise<(OpenSlot & { date: string }) | null> {
  const key = String(serviceId ?? '');
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < CACHE_MS) return hit.value;
  const start = hospitalToday();
  let value: (OpenSlot & { date: string }) | null = null;
  for (let i = 0; i < days && !value; i++) {
    const date = addDays(start, i);
    const [first] = await openSlotsForDay(date, serviceId);
    if (first) value = { ...first, date };
  }
  cache.set(key, { at: Date.now(), value });
  return value;
}

/** Tests only. */
export function clearNextSlotCache(): void { cache.clear(); }
