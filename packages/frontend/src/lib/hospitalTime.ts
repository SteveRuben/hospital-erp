/**
 * Hospital time zone: screens show and compute times in the hospital's
 * zone, not the device's. A phone set to the wrong zone (common) would
 * otherwise show appointments an hour off. The server announces the zone in
 * /api/settings/branding; until then the pilot's UTC+1 applies.
 */
const DEFAULT_ZONE = 'Africa/Douala';
let zone = DEFAULT_ZONE;

export function hospitalTimeZone(): string {
  return zone;
}

/** Ignored when not a valid IANA zone, so a bad value never breaks dates. */
export function setHospitalTimeZone(tz: string | null | undefined): void {
  if (!tz) return;
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: tz });
    zone = tz;
  } catch { /* keep the current zone */ }
}

/** Formatting options with the hospital zone: toLocale*String(intlLocale(), inTz({...})). */
export function inTz(opts: Intl.DateTimeFormatOptions = {}): Intl.DateTimeFormatOptions {
  return { ...opts, timeZone: zone };
}

/** YYYY-MM-DD of the hospital's calendar day for an instant (default: now). */
export function hospitalDay(v: string | number | Date = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(v));
}

/** Offset of the hospital zone from UTC at an instant, in minutes. */
function offsetMinutes(at: number): number {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: zone, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric',
  }).formatToParts(new Date(at));
  const n = (t: string) => Number(parts.find(p => p.type === t)?.value);
  return (Date.UTC(n('year'), n('month') - 1, n('day'), n('hour'), n('minute'), n('second')) - Math.floor(at / 1000) * 1000) / 60000;
}

/** The instant of a wall-clock time at the hospital ("2027-01-05", "08:30"). */
export function hospitalWallTime(date: string, time: string): Date {
  const [y, mo, d] = date.split('-').map(Number);
  const [h, mi = 0] = time.split(':').map(Number);
  const asUtc = Date.UTC(y, mo - 1, d, h, mi);
  return new Date(asUtc - offsetMinutes(asUtc) * 60000);
}
