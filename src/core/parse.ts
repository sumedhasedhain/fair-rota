import { planDates } from './rules';
import { isIsoDate, isTime, isTimeZone } from './time';
import { CATEGORIES, cellKey, type Counts, type Person, type Plan, type Shift } from './types';

export const LIMITS = {
  people: 60,
  shifts: 8,
  weeks: 12,
  need: 20,
  text: 60,
  skills: 10,
  leave: 50,
  requests: 100,
  holidays: 60,
  history: 2000,
  carry: 9999,
  fileBytes: 2_000_000,
};

/** A message meant for the person who made the change or opened the file. */
export class InputError extends Error {}

const fail = (message: string): never => {
  throw new InputError(message);
};
const object = (v: unknown, what: string): Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v)
    ? (v as Record<string, unknown>)
    : fail(`${what} is missing or is not an object.`);
const array = (v: unknown, what: string, max: number): unknown[] => {
  if (!Array.isArray(v)) return fail(`${what} is missing or is not a list.`);
  return v.length > max
    ? fail(`${what}: at most ${max} are allowed, and there are ${v.length}.`)
    : v;
};
const text = (v: unknown, what: string, max = LIMITS.text): string => {
  if (typeof v !== 'string') return fail(`${what} must be text.`);
  const t = v.trim();
  if (t === '') return fail(`${what} cannot be empty.`);
  if (t.length > max) return fail(`${what} can have at most ${max} characters.`);
  // Control and direction-override characters can hide what a name really says.
  if (/[\p{Cc}\u2028\u2029\u202a-\u202e\u2066-\u2069]/u.test(t))
    return fail(`${what} contains a control character.`);
  return t;
};
const id = (v: unknown, what: string): string =>
  typeof v === 'string' && /^[A-Za-z0-9_-]{1,40}$/.test(v) && v !== '__proto__'
    ? v
    : fail(`${what} is not a valid id.`);
const int = (v: unknown, what: string, min: number, max: number): number =>
  typeof v === 'number' && Number.isInteger(v) && v >= min && v <= max
    ? v
    : fail(`${what} must be a whole number from ${min} to ${max}.`);
const number = (v: unknown, what: string, min: number, max: number): number =>
  typeof v === 'number' && Number.isFinite(v) && v >= min && v <= max
    ? v
    : fail(`${what} must be a number from ${min} to ${max}.`);
const bool = (v: unknown, what: string): boolean =>
  typeof v === 'boolean' ? v : fail(`${what} must be true or false.`);
const date = (v: unknown, what: string): string =>
  isIsoDate(v) ? v : fail(`${what} must be a real date, such as 2027-03-01.`);
const time = (v: unknown, what: string): string =>
  isTime(v) ? v : fail(`${what} must be a time from 00:00 to 23:59.`);
const orNull = <T>(v: unknown, read: (v: unknown) => T): T | null => (v === null ? null : read(v));

const unique = (values: string[], what: string) => {
  const seen = new Set<string>();
  for (const v of values) {
    const key = v.toLocaleLowerCase();
    if (seen.has(key)) fail(`${what} “${v}” is used twice. Each one must be different.`);
    seen.add(key);
  }
};

const counts = (v: unknown, what: string): Counts => {
  const o = object(v, what);
  const out = {} as Counts;
  for (const c of CATEGORIES) out[c] = number(o[c], `${what} (${c})`, -LIMITS.carry, LIMITS.carry);
  return out;
};

function parseShift(v: unknown, n: number): Shift {
  const o = object(v, `Shift ${n + 1}`);
  const name = text(o.name, `The name of shift ${n + 1}`);
  const need = array(o.need, `${name}: people needed`, 7).map((x) =>
    int(x, `${name}: people needed`, 0, LIMITS.need),
  );
  if (need.length !== 7) fail(`${name}: people needed must have one number for each weekday.`);
  const skill = orNull(o.skill, (x) => text(x, `${name}: skill`));
  const skilled = int(o.skilled, `${name}: people with the skill`, 0, LIMITS.need);
  if (skilled > Math.max(...need))
    fail(`${name}: ${skilled} people with “${skill}” cannot fit in ${Math.max(...need)} places.`);
  return {
    id: id(o.id, `${name}: id`),
    name,
    code: text(o.code, `${name}: short code`, 2),
    start: time(o.start, `${name}: start`),
    end: time(o.end, `${name}: end`),
    night: bool(o.night, `${name}: night`),
    need,
    skill,
    skilled,
  };
}

function parsePerson(v: unknown, n: number, shiftIds: Set<string>): Person {
  const o = object(v, `Person ${n + 1}`);
  const name = text(o.name, `The name of person ${n + 1}`);
  const cap = (x: unknown, what: string, max: number) => orNull(x, (y) => int(y, what, 0, max));
  return {
    id: id(o.id, `${name}: id`),
    name,
    skills: [
      ...new Set(
        array(o.skills, `${name}: skills`, LIMITS.skills).map((s) => text(s, `${name}: skill`)),
      ),
    ],
    share: int(o.share, `${name}: share`, 1, 200),
    offDays: [
      ...new Set(
        array(o.offDays, `${name}: days off`, 7).map((d) => int(d, `${name}: weekday`, 0, 6)),
      ),
    ].sort(),
    maxPerWeek: cap(o.maxPerWeek, `${name}: most shifts a week`, 7),
    maxTotal: cap(o.maxTotal, `${name}: most shifts in the rota`, LIMITS.weeks * 7),
    leave: array(o.leave, `${name}: leave`, LIMITS.leave).map((l) => {
      const r = object(l, `${name}: leave`);
      const from = date(r.from, `${name}: first day of leave`);
      const to = date(r.to, `${name}: last day of leave`);
      return to < from ? fail(`${name}: leave ends before it starts.`) : { from, to };
    }),
    requests: array(o.requests, `${name}: requests`, LIMITS.requests).map((q) => {
      const r = object(q, `${name}: request`);
      if (r.kind !== 'off' && r.kind !== 'work')
        fail(`${name}: a request must be “off” or “work”.`);
      const shiftId = orNull(r.shiftId, (x) => id(x, `${name}: request`));
      if (shiftId !== null && !shiftIds.has(shiftId))
        fail(`${name}: a request names an unknown shift.`);
      return { date: date(r.date, `${name}: request`), kind: r.kind as 'off' | 'work', shiftId };
    }),
    carry: counts(o.carry, `${name}: gap at the start`),
  };
}

/**
 * Turns anything into a valid plan or throws an InputError that says what is wrong. Every plan
 * goes through here: opened files, browser storage and each edit in the forms.
 */
export function parsePlan(input: unknown): Plan {
  const o = object(input, 'The rota file');
  if (o.version !== 1) fail('This is not a fair-rota file, or a newer version made it.');
  const shifts = array(o.shifts, 'Shifts', LIMITS.shifts).map(parseShift);
  unique(
    shifts.map((s) => s.id),
    'Shift id',
  );
  unique(
    shifts.map((s) => s.name),
    'The shift name',
  );
  unique(
    shifts.map((s) => s.code),
    'The short code',
  );
  const shiftIds = new Set(shifts.map((s) => s.id));
  const people = array(o.people, 'People', LIMITS.people).map((p, i) =>
    parsePerson(p, i, shiftIds),
  );
  unique(
    people.map((p) => p.id),
    'Person id',
  );
  unique(
    people.map((p) => p.name),
    'The name',
  );
  const personIds = new Set(people.map((p) => p.id));
  const rules = object(o.rules, 'Rules');
  const w = object(o.weights, 'Weights');
  const weight = (k: string) => int(w[k], `The weight of ${k}`, 0, 10);
  const plan: Plan = {
    version: 1,
    id: id(o.id, 'The rota id'),
    title: text(o.title, 'The title'),
    sample: bool(o.sample, 'The sample mark'),
    start: date(o.start, 'The first day'),
    weeks: int(o.weeks, 'The number of weeks', 1, LIMITS.weeks),
    timeZone: isTimeZone(o.timeZone)
      ? o.timeZone
      : fail('The time zone is not known. Use a name such as Europe/London.'),
    holidays: [
      ...new Set(array(o.holidays, 'Holidays', LIMITS.holidays).map((d) => date(d, 'A holiday'))),
    ].sort(),
    shifts,
    people,
    rules: {
      minRestHours: number(rules.minRestHours, 'Minimum rest', 0, 72),
      maxConsecutiveDays: int(rules.maxConsecutiveDays, 'Days in a row', 1, 14),
    },
    weights: {
      all: weight('all'),
      nights: weight('nights'),
      weekends: weight('weekends'),
      holidays: weight('holidays'),
      requests: weight('requests'),
    },
    history: array(o.history, 'Earlier shifts', LIMITS.history)
      .map((h) => {
        const r = object(h, 'An earlier shift');
        return {
          personId: id(r.personId, 'An earlier shift: person'),
          date: date(r.date, 'An earlier shift'),
          start: time(r.start, 'An earlier shift: start'),
          end: time(r.end, 'An earlier shift: end'),
        };
      })
      .filter((h) => personIds.has(h.personId)),
    seed: int(o.seed, 'The seed', 0, 4_294_967_295),
    rota: {},
    locked: [],
  };
  // Cells that point outside the plan, for example after it got shorter, are dropped.
  const rota = object(o.rota, 'The rota');
  const locked = new Set(array(o.locked, 'Locked cells', LIMITS.people * LIMITS.weeks * 7));
  for (const d of planDates(plan))
    for (const p of people) {
      const key = cellKey(d, p.id);
      const s = Object.hasOwn(rota, key) ? rota[key] : undefined;
      if (typeof s === 'string' && shiftIds.has(s)) plan.rota[key] = s;
      if (locked.has(key)) plan.locked.push(key);
    }
  return plan;
}

export function parsePlanFile(content: string): Plan {
  let data: unknown;
  try {
    data = JSON.parse(content);
  } catch {
    return fail('This file is not valid JSON. Choose a file saved with “Save a copy”.');
  }
  return parsePlan(data);
}
