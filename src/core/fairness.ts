import { planDates } from './rules';
import { weekday } from './time';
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
  carry: number;
  now: number;
  /** carry + now */
  total: number;
  /** What an even split gives this person, including the carry-over. */
  share: number;
  /** total − share. Positive means this person carries more than their share. */
  diff: number;
}
export type Ledger = Map<string, Record<Category, Entry>>;

/**
 * Splits `now` and the carry-over between people.
 * New work is split by share % times the part of the rota the person is not on leave.
 * Old work is split by share % alone, because this rota's leave says nothing about it.
 */
export function fairShares(plan: Plan, now: Counts): Counts[] {
  const dates = planDates(plan);
  const present = plan.people.map(
    (p) =>
      (p.share * dates.filter((d) => !p.leave.some((l) => d >= l.from && d <= l.to)).length) /
      dates.length,
  );
  const presentSum = present.reduce((a, b) => a + b, 0);
  const shareSum = plan.people.reduce((a, p) => a + p.share, 0);
  return plan.people.map((p, i) => {
    const out = zero();
    for (const c of CATEGORIES) {
      const carried = plan.people.reduce((a, q) => a + q.carry[c], 0);
      out[c] =
        (presentSum > 0 ? (now[c] * present[i]!) / presentSum : 0) + (carried * p.share) / shareSum;
    }
    return out;
  });
}

export function ledger(plan: Plan): Ledger {
  const shifts = new Map(plan.shifts.map((s) => [s.id, s]));
  const sum = zero();
  const own = plan.people.map((p) => {
    const mine = zero();
    for (const date of planDates(plan)) {
      const s = shifts.get(plan.rota[cellKey(date, p.id)] ?? '');
      if (!s) continue;
      const b = burden(plan, date, s.night);
      for (const c of CATEGORIES) {
        mine[c] += b[c];
        sum[c] += b[c];
      }
    }
    return mine;
  });
  const shares = fairShares(plan, sum);
  return new Map(
    plan.people.map((p, i) => {
      const row = {} as Record<Category, Entry>;
      for (const c of CATEGORIES) {
        const total = p.carry[c] + own[i]![c];
        const share = shares[i]![c];
        row[c] = { carry: p.carry[c], now: own[i]![c], total, share, diff: total - share };
      }
      return [p.id, row];
    }),
  );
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
  const entry = ledger(plan).get(p.id)![c];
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
    if (p.maxTotal !== null && ledger(plan).get(p.id)!.all.now >= p.maxTotal)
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
    if (entry.carry > entry.share) out.push(`already carried ${entry.carry} into this rota`);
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
