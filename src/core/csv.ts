import { burden, zero } from './fairness';
import { InputError, LIMITS } from './parse';
import { planDates, WEEKDAYS } from './rules';
import { addDays, isIsoDate, isTime, weekday } from './time';
import { CATEGORIES, cellKey, type Counts, type Past, type Plan } from './types';

const HEADER = [
  'Date',
  'Weekday',
  'Shift',
  'Start',
  'End',
  'Person',
  'Night',
  'Weekend',
  'Holiday',
];
/** A spreadsheet runs a cell that starts like this as a formula. */
const FORMULA = /^[=+\-@\t\r\n＝＋－＠]/;

const quote = (value: string) => {
  const safe = FORMULA.test(value) ? `'${value}` : value;
  return /[",\r\n']/.test(safe) ? `"${safe.replaceAll('"', '""')}"` : safe;
};
const yes = (n: number) => (n > 0 ? 'yes' : 'no');

/** One line per person and shift, RFC 4180 style, with a byte order mark so Excel reads UTF-8. */
export function toCsv(plan: Plan): string {
  const lines = [HEADER.join(',')];
  for (const date of planDates(plan))
    for (const s of plan.shifts)
      for (const p of plan.people) {
        if (plan.rota[cellKey(date, p.id)] !== s.id) continue;
        const b = burden(plan, date, s.night);
        lines.push(
          [
            date,
            WEEKDAYS[weekday(date)]!,
            s.name,
            s.start,
            s.end,
            p.name,
            yes(b.nights),
            yes(b.weekends),
            yes(b.holidays),
          ]
            .map(quote)
            .join(','),
        );
      }
  return `\ufeff${lines.join('\r\n')}\r\n`;
}

export function parseCsv(content: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let quoted = false;
  const s = content.replace(/^\ufeff/, '');
  for (let i = 0; i < s.length; i++) {
    const c = s[i]!;
    if (quoted) {
      if (c !== '"') field += c;
      else if (s[i + 1] === '"') {
        field += '"';
        i++;
      } else quoted = false;
    } else if (c === '"' && field === '') quoted = true;
    else if (c === ',') {
      row.push(field);
      field = '';
    } else if (c === '\n' || c === '\r') {
      if (c === '\r' && s[i + 1] === '\n') i++;
      rows.push([...row, field]);
      row = [];
      field = '';
    } else field += c;
  }
  if (quoted) throw new InputError('The CSV file ends inside a quoted value. Export it again.');
  if (field !== '' || row.length > 0) rows.push([...row, field]);
  return rows.filter((r) => r.some((x) => x.trim() !== ''));
}

export interface PreviousRota {
  carry: Map<string, Counts>;
  history: Past[];
  shifts: number;
  /** Names in the file that are not in this plan. Their shifts are left out. */
  unknown: string[];
}

/** Days kept for the rest and days-in-a-row rules. The longest limit is 14 days. */
const TAIL_DAYS = 21;

/** Reads a rota exported by `toCsv`, or any CSV with the same column names. */
export function readPrevious(plan: Plan, content: string): PreviousRota {
  const [head, ...rows] = parseCsv(content);
  const names = (head ?? []).map((h) => h.trim().toLowerCase());
  const col = (name: string) => names.indexOf(name);
  for (const name of ['date', 'start', 'end', 'person'])
    if (col(name) < 0)
      throw new InputError(
        `The CSV file has no “${name}” column. It needs Date, Start, End and Person; Night and Holiday are optional.`,
      );
  if (rows.length === 0) throw new InputError('The CSV file has a header but no shifts.');
  if (rows.length > LIMITS.people * LIMITS.weeks * 7)
    throw new InputError(
      `The CSV file has ${rows.length} rows, which is more than one rota can hold.`,
    );
  const people = new Map(plan.people.map((p) => [p.name.toLocaleLowerCase(), p.id]));
  const out: PreviousRota = {
    carry: new Map(plan.people.map((p) => [p.id, zero()])),
    history: [],
    shifts: 0,
    unknown: [],
  };
  const seen = new Set<string>();
  rows.forEach((r, i) => {
    const line = `Row ${i + 2}`;
    const at = (name: string) => (r[col(name)] ?? '').trim();
    const flag = (name: string) => {
      const v = col(name) < 0 ? '' : at(name).toLowerCase();
      if (!['', 'yes', 'no'].includes(v))
        throw new InputError(`${line}: “${name}” must be yes or no, not “${v.slice(0, 20)}”.`);
      return v === 'yes';
    };
    const date: string = at('date');
    const start: string = at('start');
    const end: string = at('end');
    if (!isIsoDate(date))
      throw new InputError(`${line}: “${at('date').slice(0, 20)}” is not a date like 2027-03-01.`);
    if (!isTime(start) || !isTime(end))
      throw new InputError(`${line}: start and end must be times like 07:30.`);
    if (date >= plan.start)
      throw new InputError(
        `${line} is on ${date}, but this rota starts on ${plan.start}. Choose the rota before this one, or move the first day.`,
      );
    const [night, holiday] = [flag('night'), flag('holiday')];
    const name = at('person').replace(/^'(?=[=+\-@＝＋－＠])/, '');
    const personId = people.get(name.toLocaleLowerCase());
    if (personId === undefined) {
      const short = name.slice(0, LIMITS.text) || '(no name)';
      if (!out.unknown.includes(short)) out.unknown.push(short);
      return;
    }
    if (seen.has(cellKey(date, personId)))
      throw new InputError(
        `${line}: ${name} already has a shift on ${date}. One shift a day is the limit.`,
      );
    seen.add(cellKey(date, personId));
    const b = burden({ holidays: holiday ? [date] : [] }, date, night);
    const sum = out.carry.get(personId)!;
    for (const c of CATEGORIES) sum[c] += b[c];
    out.shifts++;
    if (date >= addDays(plan.start, -TAIL_DAYS)) out.history.push({ personId, date, start, end });
  });
  if (out.shifts === 0)
    throw new InputError(
      'No name in the CSV file matches a person in this rota. Check the spelling.',
    );
  return out;
}

export function withPrevious(plan: Plan, previous: PreviousRota): Plan {
  return {
    ...plan,
    history: previous.history,
    people: plan.people.map((p) => ({ ...p, carry: previous.carry.get(p.id)! })),
  };
}
