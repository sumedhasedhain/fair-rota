const DAY = 86_400_000;
const MINUTE = 60_000;

export const dayNumber = (iso: string) => Date.parse(`${iso}T00:00:00Z`) / DAY;
export const isoDate = (day: number) => new Date(day * DAY).toISOString().slice(0, 10);
export const addDays = (iso: string, days: number) => isoDate(dayNumber(iso) + days);
/** Monday = 0 … Sunday = 6. 1970-01-01 was a Thursday. */
export const weekday = (iso: string) => (((dayNumber(iso) + 3) % 7) + 7) % 7;

export function isIsoDate(value: unknown): value is string {
  if (typeof value !== 'string' || !/^(19|20|21)\d\d-\d\d-\d\d$/.test(value)) return false;
  const ms = Date.parse(`${value}T00:00:00Z`);
  return Number.isFinite(ms) && new Date(ms).toISOString().startsWith(value);
}
export const isTime = (value: unknown): value is string =>
  typeof value === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(value);

const formatters = new Map<string, Intl.DateTimeFormat>();
function formatter(timeZone: string) {
  let f = formatters.get(timeZone);
  if (!f) {
    f = new Intl.DateTimeFormat('en-US', {
      timeZone,
      hourCycle: 'h23',
      year: 'numeric',
      month: 'numeric',
      day: 'numeric',
      hour: 'numeric',
      minute: 'numeric',
      second: 'numeric',
    });
    formatters.set(timeZone, f);
  }
  return f;
}
export function isTimeZone(value: unknown): value is string {
  if (typeof value !== 'string' || value === '' || value.length > 64) return false;
  try {
    formatter(value);
    return true;
  } catch {
    return false;
  }
}

/** Offset from UTC in milliseconds that the zone uses at this instant. */
function offsetAt(ms: number, timeZone: string) {
  const p: Record<string, number> = {};
  for (const { type, value } of formatter(timeZone).formatToParts(ms)) p[type] = Number(value);
  return Date.UTC(p.year!, p.month! - 1, p.day!, p.hour!, p.minute!, p.second!) - ms;
}

const instants = new Map<string, number>();
/**
 * Wall-clock time to a UTC instant in milliseconds, as RFC 5545 section 3.3.5 defines it:
 * a time that occurs twice means the first one, and a time that is skipped uses the
 * offset in force before the gap.
 */
export function toInstant(date: string, time: string, timeZone: string): number {
  const key = `${date}T${time}|${timeZone}`;
  const cached = instants.get(key);
  if (cached !== undefined) return cached;
  const local = Date.parse(`${date}T${time}:00Z`);
  const before = offsetAt(local - DAY, timeZone);
  const after = offsetAt(local + DAY, timeZone);
  let result = local - before;
  if (offsetAt(result, timeZone) !== before && offsetAt(local - after, timeZone) === after)
    result = local - after;
  if (instants.size > 50_000) instants.clear();
  instants.set(key, result);
  return result;
}

/**
 * Start and end of a shift that begins on `date`, in whole minutes since 1970 UTC. A shift that
 * starts inside a skipped hour could end before it starts; it keeps its wall-clock length instead.
 */
export function shiftSpan(date: string, s: { start: string; end: string }, timeZone: string) {
  const endDate = s.end <= s.start ? addDays(date, 1) : date;
  const start = toInstant(date, s.start, timeZone) / MINUTE;
  const end = toInstant(endDate, s.end, timeZone) / MINUTE;
  if (end > start) return { start, end };
  const wall = Date.parse(`${endDate}T${s.end}Z`) - Date.parse(`${date}T${s.start}Z`);
  return { start, end: start + wall / MINUTE };
}

/** Calendar days the shift touches. One that ends at exactly 00:00 does not touch the next day. */
export const touchesNextDay = (s: { start: string; end: string }) =>
  s.end <= s.start && s.end !== '00:00';

const long = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'UTC',
  weekday: 'short',
  day: 'numeric',
  month: 'short',
});
/** "Sat 14 Mar" */
export const showDate = (iso: string) => long.format(dayNumber(iso) * DAY).replace(',', '');
export const showRange = (from: string, to: string) =>
  from === to ? showDate(from) : `${showDate(from)} to ${showDate(to)}`;
