import { planDates } from './rules';
import { shiftSpan, weekday } from './time';
import {
  CATEGORIES,
  cellKey,
  type Category,
  type Counts,
  type Person,
  type Plan,
  type Request,
  type Shift,
} from './types';

export const zero = (): Counts => ({ all: 0, nights: 0, weekends: 0, holidays: 0 });

/** Which burdens one shift on one date counts towards. The start date decides. */
export function burden(plan: Pick<Plan, 'holidays'>, date: string, night: boolean): Counts {
  return {
    all: 1,
    nights: night ? 1 : 0,
    weekends: weekday(date) >= 5 ? 1 : 0,
    holidays: plan.holidays.includes(date) ? 1 : 0,
  };
}

export interface Entry {
  /** The gap brought in from earlier rotas. */
  before: number;
  /** Shifts of this kind in this rota. */
  now: number;
  /** An even split of this rota's shifts, for this person. */
  share: number;
  /** share − before: what brings this person level with the others. The solver aims for this. */
  aim: number;
  /** now − aim. Positive means more than their share, earlier rotas included. */
  diff: number;
}
/** Shown for information. The solver does not balance hours, and they are not carried over. */
export interface Hours {
  now: number;
  share: number;
  diff: number;
}
export type Row = Record<Category, Entry> & { hours: Hours };
export type Ledger = Map<string, Row>;

/** Each person's part of this rota's work: share % times the part of it they are not on leave. */
function parts(plan: Plan): number[] {
  const dates = planDates(plan);
  const present = plan.people.map(
    (p) => p.share * dates.filter((d) => !p.leave.some((l) => d >= l.from && d <= l.to)).length,
  );
  const sum = present.reduce((a, b) => a + b, 0);
  return present.map((x) => (sum > 0 ? x / sum : 0));
}

/**
 * Makes gaps add up to zero, by splitting what is left over by share %. Only then do they say who
 * is ahead of whom. They stop adding up when someone leaves, or when a gap is typed in.
 */
export function level(people: Pick<Person, 'share'>[], gaps: Counts[]): Counts[] {
  const shares = people.reduce((a, p) => a + p.share, 0);
  const sum = zero();
  for (const g of gaps) for (const c of CATEGORIES) sum[c] += g[c];
  return gaps.map((g, i) => {
    const out = zero();
    for (const c of CATEGORIES) out[c] = g[c] - (sum[c] * people[i]!.share) / shares;
    return out;
  });
}

/** What the solver aims for: an even split of `now`, less the gap each person starts with. */
export function aims(plan: Plan, now: Counts): { before: Counts; share: Counts; aim: Counts }[] {
  const before = level(
    plan.people,
    plan.people.map((p) => p.carry),
  );
  return parts(plan).map((part, i) => {
    const [share, aim] = [zero(), zero()];
    for (const c of CATEGORIES) {
      share[c] = now[c] * part;
      aim[c] = share[c] - before[i]![c];
    }
    return { before: before[i]!, share, aim };
  });
}

export function ledger(plan: Plan): Ledger {
  const shifts = new Map(plan.shifts.map((s) => [s.id, s]));
  const sum = zero();
  let allMinutes = 0;
  const own = plan.people.map((p) => {
    const mine = zero();
    let minutes = 0;
    for (const date of planDates(plan)) {
      const s = shifts.get(plan.rota[cellKey(date, p.id)] ?? '');
      if (!s) continue;
      const b = burden(plan, date, s.night);
      for (const c of CATEGORIES) {
        mine[c] += b[c];
        sum[c] += b[c];
      }
      const span = shiftSpan(date, s, plan.timeZone);
      minutes += span.end - span.start;
    }
    allMinutes += minutes;
    return { mine, minutes };
  });
  const aimed = aims(plan, sum);
  const part = parts(plan);
  return new Map(
    plan.people.map((p, i) => {
      const hours = own[i]!.minutes / 60;
      const even = (allMinutes / 60) * part[i]!;
      const row = { hours: { now: hours, share: even, diff: hours - even } } as Row;
      for (const c of CATEGORIES) {
        const { before, share, aim } = aimed[i]!;
        const now = own[i]!.mine[c];
        row[c] = { before: before[c], now, share: share[c], aim: aim[c], diff: now - aim[c] };
      }
      return [p.id, row];
    }),
  );
}

/** The shortest and longest shift on the rota's pattern, in hours. */
export function shiftLengths(plan: Plan): [number, number] {
  const used = plan.shifts
    .filter((s) => s.need.some((n) => n > 0))
    .map((s) => {
      const span = shiftSpan(plan.start, s, 'UTC');
      return (span.end - span.start) / 60;
    });
  return used.length === 0 ? [0, 0] : [Math.min(...used), Math.max(...used)];
}

export function isMet(plan: Plan, p: Person, r: Request): boolean {
  const worked = plan.rota[cellKey(r.date, p.id)] ?? null;
  const hit = r.shiftId === null ? worked !== null : worked === r.shiftId;
  return r.kind === 'work' ? hit : !hit;
}

export const requestsInPlan = (plan: Plan, p: Person) => {
  const dates = new Set(planDates(plan));
  return p.requests.filter((r) => dates.has(r.date));
};

/**
 * The number the solver makes small: for each person and burden, the squared distance from the
 * fair share, plus the square of the requests refused, so refusals are spread out as well.
 */
export function unfairness(plan: Plan): number {
  const book = ledger(plan);
  let cost = 0;
  for (const p of plan.people) {
    const row = book.get(p.id)!;
    for (const c of CATEGORIES) cost += plan.weights[c] * row[c].diff ** 2;
    const refused = requestsInPlan(plan, p).filter((r) => !isMet(plan, p, r)).length;
    cost += plan.weights.requests * refused ** 2;
  }
  return cost;
}

const list = (items: string[]) => items.join(', ');

/** Facts about one person that push them away from their fair share. */
export function reasonsForGap(plan: Plan, p: Person, c: Category): string[] {
  const row = ledger(plan).get(p.id)!;
  const entry = row[c];
  const out: string[] = [];
  const dates = planDates(plan);
  const counts = (s: Shift, date: string) =>
    s.need[weekday(date)]! > 0 && burden(plan, date, s.night)[c] === 1;
  if (entry.diff < 0) {
    const relevant = dates.filter((d) => plan.shifts.some((s) => counts(s, d)));
    const blocked = relevant.filter((d) => p.offDays.includes(weekday(d))).length;
    if (blocked > 0)
      out.push(
        blocked === relevant.length
          ? 'never works on the days that have these shifts'
          : `never works on ${blocked} of the ${relevant.length} days that have these shifts`,
      );
    if (blocked === relevant.length) return out;
    for (const s of plan.shifts)
      if (s.skill !== null && !p.skills.includes(s.skill) && dates.some((d) => counts(s, d)))
        out.push(`does not have “${s.skill}”, which ${s.name} asks for`);
    if (p.maxTotal !== null && row.all.now >= p.maxTotal)
      out.push(`is at the limit of ${p.maxTotal} shifts in this rota`);
    if (p.maxPerWeek !== null) {
      const full = Array.from({ length: plan.weeks }, (_, w) =>
        dates.slice(w * 7, w * 7 + 7).filter((d) => plan.rota[cellKey(d, p.id)]),
      ).filter((w) => w.length >= p.maxPerWeek!).length;
      if (full > 0)
        out.push(
          `is at the limit of ${p.maxPerWeek} a week in ${full} ${full === 1 ? 'week' : 'weeks'}`,
        );
    }
  } else {
    if (entry.aim < 0) out.push('started so far ahead that one rota cannot even it out');
    const skills = plan.shifts
      .filter(
        (s) => s.skill !== null && p.skills.includes(s.skill) && dates.some((d) => counts(s, d)),
      )
      .map((s) => {
        const n = plan.people.filter((q) => q.skills.includes(s.skill!)).length;
        return `${s.name} (${n} people have “${s.skill}”)`;
      });
    if (skills.length > 0) out.push(`has a skill that is asked for on ${list(skills)}`);
  }
  const mine = plan.locked.filter((k) => k.endsWith(`|${p.id}`) && dates.includes(k.slice(0, 10)));
  if (mine.length > 0) out.push(`has ${mine.length} locked ${mine.length === 1 ? 'day' : 'days'}`);
  return out;
}
