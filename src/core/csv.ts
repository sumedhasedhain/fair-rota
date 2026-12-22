import { burden, ledger, level, zero } from './fairness';
import { InputError, LIMITS } from './parse';
import { planDates, WEEKDAYS } from './rules';
import { addDays, isIsoDate, isTime, shiftSpan, weekday } from './time';
import {
  CATEGORIES,
  cellKey,
  type Category,
  type Counts,
  type Past,
  type Person,
  type Plan,
} from './types';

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
  'Hours',
  'Shifts of this person',
];
/** How far each person ends above (+) or below (−) their fair share. The next rota starts there. */
const GAPS: Record<Category, string> = {
  all: 'Gap in shifts',
  nights: 'Gap in nights',
  weekends: 'Gap in weekends',
  holidays: 'Gap in holidays',
};
/** A spreadsheet runs a cell that starts like this as a formula. */
const FORMULA = /^'*[=+\-@\t\r\n＝＋－＠]/;

const quote = (value: string) => {
  const safe = FORMULA.test(value) ? `'${value}` : value;
  return /[",\r\n']/.test(safe) ? `"${safe.replaceAll('"', '""')}"` : safe;
};
const round = (n: number) => Math.round(n * 100) / 100 + 0;
const yes = (n: number) => (n > 0 ? 'yes' : 'no');

/**
 * One line per person and shift, RFC 4180 style, with a byte order mark so Excel reads UTF-8.
 * Someone without a shift gets one line with no date, so that their gap is not lost.
 */
export function toCsv(plan: Plan): string {
  const book = ledger(plan);
  const lines = [[...HEADER, ...CATEGORIES.map((c) => GAPS[c])].join(',')];
  const add = (p: Person, cells: string[]) => {
    const row = book.get(p.id)!;
    // The numbers are ours, so a minus sign here is not a formula and is not marked as one.
    const own = [row.all.now, ...CATEGORIES.map((c) => round(row[c].diff))];
    lines.push([...cells.map(quote), ...own].join(','));
  };
  for (const date of planDates(plan))
    for (const s of plan.shifts)
      for (const p of plan.people) {
        if (plan.rota[cellKey(date, p.id)] !== s.id) continue;
        const b = burden(plan, date, s.night);
        const span = shiftSpan(date, s, plan.timeZone);
        add(p, [
          date,
          WEEKDAYS[weekday(date)]!,
          s.name,
          s.start,
          s.end,
          p.name,
          yes(b.nights),
          yes(b.weekends),
          yes(b.holidays),
          String(round((span.end - span.start) / 60)),
        ]);
      }
  for (const p of plan.people)
    if (book.get(p.id)!.all.now === 0) add(p, ['', '', '', '', '', p.name, '', '', '', '']);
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
  /** The gap each person starts the new rota with. */
  carry: Map<string, Counts>;
  history: Past[];
  shifts: number;
  /** First and last day with a shift. */
  from: string;
  to: string;
  /** Names in the file that are not in this plan. */
  unknown: string[];
  /** People in this plan who are not in the file. They start level, at 0. */
  missing: string[];
  /** True when the file had no gap columns, so an even split by share had to stand in. */
  estimated: boolean;
}

/** Days kept for the rest and days-in-a-row rules. The longest limit is 14 days. */
const TAIL_DAYS = 21;

/** Reads a rota exported by `toCsv`, or any CSV with the same column names. */
export function readPrevious(plan: Plan, content: string): PreviousRota {
  const [head, ...rows] = parseCsv(content);
  const names = (head ?? []).map((h) => h.trim().toLowerCase());
  const col = (name: string) => names.indexOf(name.toLowerCase());
  for (const name of ['date', 'start', 'end', 'person'])
    if (col(name) < 0)
      throw new InputError(
        `The CSV file has no “${name}” column. It needs Date, Start, End and Person; the other columns are optional.`,
      );
  if (rows.length === 0) throw new InputError('The CSV file has a header but no shifts.');
  if (rows.length > LIMITS.people * LIMITS.weeks * 7)
    throw new InputError(
      `The CSV file has ${rows.length} rows, which is more than one rota can hold.`,
    );
  const own = new Map(plan.people.map((p) => [p.name.toLocaleLowerCase(), p]));
  const withGaps = CATEGORIES.every((c) => col(GAPS[c]) >= 0);
  /** Everyone in the file, known here or not: the gaps only add up with all of them. */
  const file = new Map<
    string,
    { name: string; load: Counts; gap: Counts; rows: number; said: number | null }
  >();
  const seen = new Set<string>();
  const history: Past[] = [];
  let [from, to] = ['', ''];

  rows.forEach((r, i) => {
    const line = `Row ${i + 2}`;
    const at = (name: string) => (col(name) < 0 ? '' : (r[col(name)] ?? '').trim());
    const flag = (name: string) => {
      const v = at(name).toLowerCase();
      if (!['', 'yes', 'no'].includes(v))
        throw new InputError(`${line}: “${name}” must be yes or no, not “${v.slice(0, 20)}”.`);
      return v === 'yes';
    };
    const num = (name: string) => {
      const n = at(name) === '' ? NaN : Number(at(name));
      if (!Number.isFinite(n) || Math.abs(n) > LIMITS.carry)
        throw new InputError(
          `${line}: “${name}” must be a number, not “${at(name).slice(0, 20)}”.`,
        );
      return n;
    };
    const name = at('person')
      .replace(/^'(?='*[=+\-@＝＋－＠])/, '')
      .slice(0, LIMITS.text);
    if (name === '') throw new InputError(`${line} has no name in the Person column.`);
    const key = name.toLocaleLowerCase();
    let entry = file.get(key);
    if (!entry) {
      const gap = zero();
      if (withGaps) for (const c of CATEGORIES) gap[c] = num(GAPS[c]);
      const said = col('Shifts of this person') < 0 ? null : num('Shifts of this person');
      entry = { name, load: zero(), gap, rows: 0, said };
      file.set(key, entry);
    }
    const [date, start, end] = [at('date'), at('start'), at('end')];
    // A line without a shift only passes on the gap of someone who had none.
    if (withGaps && date === '' && start === '' && end === '') return;
    if (!isIsoDate(date))
      throw new InputError(`${line}: “${at('date').slice(0, 20)}” is not a date like 2027-03-01.`);
    if (!isTime(start) || !isTime(end))
      throw new InputError(`${line}: start and end must be times like 07:30.`);
    if (date >= plan.start)
      throw new InputError(
        `${line} is on ${date}, but this rota starts on ${plan.start}. Choose the rota before this one, or move the first day.`,
      );
    const [night, holiday] = [flag('night'), flag('holiday')];
    if (seen.has(`${date}|${key}`))
      throw new InputError(
        `${line}: ${name} already has a shift on ${date}. One shift a day is the limit.`,
      );
    seen.add(`${date}|${key}`);
    if (from === '' || date < from) from = date;
    if (date > to) to = date;
    entry.rows++;
    const b = burden({ holidays: holiday ? [date] : [] }, date, night);
    for (const c of CATEGORIES) entry.load[c] += b[c];
    const person = own.get(key);
    if (person && date >= addDays(plan.start, -TAIL_DAYS))
      history.push({ personId: person.id, date, start, end });
  });

  for (const e of file.values())
    if (e.said !== null && e.said !== e.rows)
      throw new InputError(
        `The file has ${e.rows} of the ${e.said} shifts of ${e.name}. It looks cut off or edited. Export it again.`,
      );
  if (seen.size === 0) throw new InputError('The CSV file has a header but no shifts.');
  const both = plan.people.filter((p) => file.has(p.name.toLocaleLowerCase()));
  if (both.length === 0)
    throw new InputError(
      'No name in the CSV file matches a person in this rota. Check the spelling.',
    );

  // Without gap columns, an even split between everyone in the file is the best guess.
  const everyone = [...file].map(([key, e]) => ({ e, share: own.get(key)?.share ?? 100 }));
  if (!withGaps)
    level(
      everyone,
      everyone.map((x) => x.e.load),
    ).forEach((gap, i) => (everyone[i]!.e.gap = gap));

  // Whoever left takes their gap along. The rest is levelled between those who stay, not with
  // people who are new, because they had no part in it.
  const stay = level(
    both,
    both.map((p) => file.get(p.name.toLocaleLowerCase())!.gap),
  );
  const carry = new Map(plan.people.map((p) => [p.id, zero()]));
  both.forEach((p, i) => {
    for (const c of CATEGORIES) carry.get(p.id)![c] = round(stay[i]![c]);
  });
  return {
    carry,
    history,
    shifts: both.reduce((a, p) => a + file.get(p.name.toLocaleLowerCase())!.rows, 0),
    from,
    to,
    unknown: [...file].filter(([key]) => !own.has(key)).map(([, e]) => e.name),
    missing: plan.people.filter((p) => !both.includes(p)).map((p) => p.name),
    estimated: !withGaps,
  };
}

export function withPrevious(plan: Plan, previous: PreviousRota): Plan {
  return {
    ...plan,
    history: previous.history,
    people: plan.people.map((p) => ({ ...p, carry: previous.carry.get(p.id)! })),
  };
}
