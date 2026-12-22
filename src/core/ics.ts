import { planDates } from './rules';
import { shiftSpan } from './time';
import { cellKey, type Plan } from './types';

/** RFC 5545 section 3.3.11 */
const escape = (s: string) => s.replace(/[\\;,]/g, (c) => `\\${c}`).replace(/\r\n|\r|\n/g, '\\n');

/** RFC 5545 section 3.1: at most 75 octets a line, never cutting a character in half. */
export function fold(line: string): string {
  const encoder = new TextEncoder();
  let out = '';
  let size = 0;
  for (const c of line) {
    const n = encoder.encode(c).length;
    if (size + n > 75) {
      out += '\r\n ';
      size = 1;
    }
    out += c;
    size += n;
  }
  return out;
}

const stamp = (ms: number) => new Date(ms).toISOString().replace(/[-:]|\.\d{3}/g, '');

/**
 * The rota as a calendar, for everyone or for one person. Times are written in UTC, so a clock
 * change needs no time zone table in the file and no calendar program can read it differently.
 * Null when there is no shift to export: RFC 5545, section 3.6, does not allow an empty calendar.
 */
export function toIcs(plan: Plan, personId: string | null, now: number): string | null {
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//fair-rota//fair-rota 0.1//EN',
    'CALSCALE:GREGORIAN',
  ];
  for (const date of planDates(plan))
    for (const p of plan.people) {
      if (personId !== null && p.id !== personId) continue;
      const s = plan.shifts.find((x) => x.id === plan.rota[cellKey(date, p.id)]);
      if (!s) continue;
      const span = shiftSpan(date, s, plan.timeZone);
      const summary = personId === null ? `${s.name}: ${p.name}` : `${s.name} (${plan.title})`;
      lines.push(
        'BEGIN:VEVENT',
        `UID:${plan.id}-${date}-${p.id}@fair-rota.invalid`,
        `DTSTAMP:${stamp(now)}`,
        `DTSTART:${stamp(span.start * 60_000)}`,
        `DTEND:${stamp(span.end * 60_000)}`,
        `SUMMARY:${escape(summary)}`,
        'END:VEVENT',
      );
    }
  if (lines.length === 4) return null;
  lines.push('END:VCALENDAR');
  return `${lines.map(fold).join('\r\n')}\r\n`;
}
