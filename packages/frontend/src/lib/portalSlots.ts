import { localISODate } from './localDate';
import { hospitalWallTime } from './hospitalTime';

const pad = (n: string) => n.padStart(2, '0');

/** "2027-01-05" + "8:30" → "2027-01-05T08:30:00" (hospital time, no zone:
 *  the server reads it in the hospital's zone). The server
 *  used to send "8:30", and "…T8:30:00" is not a valid date-time: every
 *  booking before 10:00 failed. */
export function slotDateTime(date: string, slot: string): string {
  const [h, m = '00'] = slot.split(':');
  return `${date}T${pad(h)}:${pad(m)}:00`;
}

/** Slots still open: on the hospital's today, those already started are dropped. */
export function openSlots(slots: string[], date: string, now: Date = new Date()): string[] {
  if (date !== localISODate(now)) return slots;
  return slots.filter(s => hospitalWallTime(date, s).getTime() > now.getTime());
}
