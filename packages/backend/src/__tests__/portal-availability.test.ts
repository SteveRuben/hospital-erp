/**
 * Slots offered to patients online belong to a doctor who works then and is
 * free. Before, the portal offered 08:00–17:00 whatever the doctors' hours.
 */
import { describe, it, expect, beforeEach, jest } from '@jest/globals';

const doctors = [
  { id: 2, nom: 'Martin', prenom: 'Jean', specialite: 'Médecine générale', serviceId: 11 },
  { id: 3, nom: 'Ngo', prenom: 'Clarisse', specialite: 'Pédiatrie', serviceId: 12 },
  { id: 4, nom: 'Abena', prenom: 'Paul', specialite: null, serviceId: 11 },
  { id: 5, nom: 'Bell', prenom: 'Rose', specialite: null, serviceId: null },
];
let withHours: number[] = [];
let free: Record<number, Record<string, string[]>> = {};
let lastUserWhere: unknown = null;
let generic: Array<{ date_rdv: Date }> = [];

const prisma = {
  user: { findMany: async (args: { where: Record<string, unknown> }) => {
    lastUserWhere = args.where;
    const sid = args.where.serviceId as number | undefined;
    return doctors.filter(d => sid === undefined || d.serviceId === sid);
  } },
  medecinDisponibilite: { findMany: async (args: { where: { medecinUserId: { in: number[] } } }) =>
    withHours.filter(id => args.where.medecinUserId.in.includes(id)).map(medecinUserId => ({ medecinUserId })) },
  $queryRaw: async () => generic,
};
jest.unstable_mockModule('../config/db.js', () => ({ prisma, default: { prisma } }));
jest.unstable_mockModule('../services/medecin-availability.js', () => ({
  listFreeSlots: async (id: number, date: string) => free[id]?.[date] ?? [],
}));

const { openSlotsForDay, nextOpenSlot, clearNextSlotCache } = await import('../services/portal-availability.js');
const { hospitalToday } = await import('../config/timezone.js');

const FUTURE = '2031-03-03';

beforeEach(() => { withHours = []; free = {}; generic = []; lastUserWhere = null; clearNextSlotCache(); });

describe('slots of a day', () => {
  it('gives each free time to a doctor who works then', async () => {
    withHours = [2, 4];
    free = { 2: { [FUTURE]: ['08:00', '08:30'] }, 4: { [FUTURE]: ['08:30', '09:00', '09:30'] } };
    const slots = await openSlotsForDay(FUTURE);
    expect(slots.map(s => s.heure)).toEqual(['08:00', '08:30', '09:00', '09:30']);
    expect(slots.every(s => s.medecin_id !== null)).toBe(true);
    expect(slots.find(s => s.heure === '08:00')!.medecin_id).toBe(2);
  });

  it('a time both doctors have goes to the less busy one', async () => {
    withHours = [2, 4];
    free = { 2: { [FUTURE]: ['08:30'] }, 4: { [FUTURE]: ['08:30', '09:00', '09:30'] } };
    const slot = (await openSlotsForDay(FUTURE)).find(s => s.heure === '08:30')!;
    expect(slot.medecin_id).toBe(4);
    expect(slot.medecin_nom).toBe('Abena');
  });

  it('a chosen service offers its own doctors and those not assigned to a service', async () => {
    withHours = [2, 3, 5];
    free = { 2: { [FUTURE]: ['08:00'] }, 3: { [FUTURE]: ['10:00'] }, 5: { [FUTURE]: ['11:00'] } };
    const slots = await openSlotsForDay(FUTURE, 12);
    expect(lastUserWhere).toMatchObject({ role: 'medecin', suspended: false });
    expect(slots.map(s => [s.heure, s.medecin_id])).toEqual([['10:00', 3], ['11:00', 5]]);
  });

  it('a service none of whose doctors works offers nothing, not unguarded generic times', async () => {
    withHours = [2]; // only a doctor of service 11 has hours
    free = { 2: { [FUTURE]: ['08:00'] } };
    expect(await openSlotsForDay(FUTURE, 12)).toEqual([]);
  });

  it('with no published hours, keeps the generic half hours without a doctor', async () => {
    generic = [];
    const slots = await openSlotsForDay(FUTURE);
    expect(slots[0]).toEqual({ heure: '08:00', medecin_id: null, medecin_nom: null, medecin_prenom: null, specialite: null });
    expect(slots).toHaveLength(18);
  });

  it('offers nothing for a past day or a malformed date', async () => {
    withHours = [2];
    free = { 2: { '2020-01-06': ['08:00'] } };
    expect(await openSlotsForDay('2020-01-06')).toEqual([]);
    expect(await openSlotsForDay('lundi')).toEqual([]);
  });
});

describe('next free slot', () => {
  it('skips full days and returns the first free time with its date', async () => {
    withHours = [2];
    const today = hospitalToday();
    const [y, m, d] = today.split('-').map(Number);
    const in3 = new Date(Date.UTC(y, m - 1, d + 3)).toISOString().slice(0, 10);
    free = { 2: { [in3]: ['09:00', '09:30'] } };
    const next = await nextOpenSlot();
    expect(next).toMatchObject({ date: in3, heure: '09:00', medecin_id: 2 });
  });

  it('is null when nothing is free in the next 14 days', async () => {
    withHours = [2];
    expect(await nextOpenSlot()).toBeNull();
  });
});
