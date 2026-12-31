import { hospitalDay } from './hospitalTime';

/** YYYY-MM-DD of the hospital's calendar day (toISOString would give the UTC day). */
export function localISODate(d: Date = new Date()): string {
  return hospitalDay(d);
}
