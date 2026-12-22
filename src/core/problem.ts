import { daysTouched, planDates } from './rules';
import { addDays, shiftSpan, weekday } from './time';
import { cellKey, type Plan } from './types';

const NO_LIMIT = 1_000_000;

export interface Seat {
  slot: number;
  day: number;
  shift: number;
  needsSkill: boolean;
}

/**
 * The plan as arrays. Every place to fill is a "seat": a shift that needs 3 people, one of them
 * a first-aider, has one seat that needs the skill and two that do not.
 */
export interface Problem {
  P: number;
  D: number;
  S: number;
  seats: Seat[];
  /** Seats of one shift on one day, skill seats first. */
  slots: { day: number; shift: number; seats: number[] }[];
  /** seat * P + person → may this person ever sit here (leave, weekdays, skill, locks)? */
  eligible: Uint8Array;
  /** seat → the person locked there, or -1. */
  fixed: Int32Array;
  /** person * D + day → 1 when the solver must not change the cell. */
  pinned: Uint8Array;
  /** Locked work that has no seat because its cover rule is switched off. */
  extra: { person: number; day: number; shift: number }[];
  /** day * S + shift → minutes since 1970 */
  startAt: Float64Array;
  endAt: Float64Array;
  minRest: number;
  maxRun: number;
  weekCap: number[];
  totalCap: number[];
  /** End of the last shift before this rota, and days in a row worked up to its first day. */
  lastEnd: Float64Array;
  runBefore: Int32Array;
  /** The locked cells contradict the rules on their own. */
  contradiction: boolean;
}

/** Every hard rule of the plan as an id that can be switched on or off. */
export function ruleIds(plan: Plan): string[] {
  const dates = planDates(plan);
  const ids: string[] = ['rest', 'run'];
  if (plan.history.length > 0) ids.push('history');
  plan.people.forEach((p, i) => {
    if (p.maxTotal !== null) ids.push(`total|${i}`);
    if (p.maxPerWeek !== null) ids.push(`week|${i}`);
  });
  const lockedWork = new Set(plan.locked.map((k) => `${k.slice(0, 10)}|${plan.rota[k] ?? ''}`));
  dates.forEach((date, d) =>
    plan.shifts.forEach((s, i) => {
      const need = s.need[weekday(date)]!;
      if (need > 0 && s.skill !== null && s.skilled > 0) ids.push(`skill|${d}|${i}`);
      if (need > 0 || lockedWork.has(`${date}|${s.id}`)) ids.push(`cover|${d}|${i}`);
    }),
  );
  plan.people.forEach((p, i) => {
    if (p.offDays.length > 0) ids.push(`off|${i}`);
    p.leave.forEach((l, j) => {
      // A night shift on the last day runs into the day after the rota.
      if (l.to >= dates[0]! && l.from <= addDays(dates.at(-1)!, 1)) ids.push(`leave|${i}|${j}`);
    });
  });
  const people = new Map(plan.people.map((p, i) => [p.id, i]));
  const days = new Map(dates.map((d, i) => [d, i]));
  for (const key of plan.locked) {
    const day = days.get(key.slice(0, 10));
    const person = people.get(key.slice(11));
    if (day !== undefined && person !== undefined) ids.push(`lock|${day}|${person}`);
  }
  return ids;
}

/** Builds the arrays. With `active`, only the rules in that set apply. */
export function compile(plan: Plan, active?: ReadonlySet<string>): Problem {
  const on = (id: string) => !active || active.has(id);
  const dates = planDates(plan);
  const [P, D, S] = [plan.people.length, dates.length, plan.shifts.length];
  const shiftIndex = new Map(plan.shifts.map((s, i) => [s.id, i]));
  const startAt = new Float64Array(D * S);
  const endAt = new Float64Array(D * S);
  const seats: Seat[] = [];
  const slots: Problem['slots'] = [];
  const slotAt = new Map<number, number>();

  dates.forEach((date, day) =>
    plan.shifts.forEach((s, shift) => {
      const span = shiftSpan(date, s, plan.timeZone);
      startAt[day * S + shift] = span.start;
      endAt[day * S + shift] = span.end;
      const need = s.need[weekday(date)]!;
      const skilled =
        s.skill !== null && on(`skill|${day}|${shift}`) ? Math.min(s.skilled, need) : 0;
      const covered = on(`cover|${day}|${shift}`);
      const count = covered ? need : skilled;
      if (count === 0) return;
      const slot = { day, shift, seats: [] as number[] };
      for (let i = 0; i < count; i++) {
        slot.seats.push(seats.length);
        seats.push({ slot: slots.length, day, shift, needsSkill: i < skilled });
      }
      slotAt.set(day * S + shift, slots.length);
      slots.push(slot);
    }),
  );

  // Which people can start which shift at all.
  const free = new Uint8Array(P * D * S);
  plan.people.forEach((p, i) => {
    const leave = p.leave.filter((_, j) => on(`leave|${i}|${j}`));
    const offDays = on(`off|${i}`) ? p.offDays : [];
    dates.forEach((date, d) =>
      plan.shifts.forEach((s, k) => {
        const ok = daysTouched(date, s).every(
          (t) => !offDays.includes(weekday(t)) && !leave.some((l) => t >= l.from && t <= l.to),
        );
        free[(i * D + d) * S + k] = ok ? 1 : 0;
      }),
    );
  });

  const pinned = new Uint8Array(P * D);
  const fixed = new Int32Array(seats.length).fill(-1);
  const extra: Problem['extra'] = [];
  let contradiction = false;
  const hasSkill = (person: number, shift: number) => {
    const skill = plan.shifts[shift]!.skill;
    return skill !== null && plan.people[person]!.skills.includes(skill);
  };
  const locked = new Set(plan.locked);
  dates.forEach((date, d) => {
    const work: { person: number; shift: number }[] = [];
    plan.people.forEach((p, i) => {
      const key = cellKey(date, p.id);
      if (!locked.has(key) || !on(`lock|${d}|${i}`)) return;
      pinned[i * D + d] = 1;
      const shift = shiftIndex.get(plan.rota[key] ?? '');
      if (shift !== undefined) work.push({ person: i, shift });
    });
    // A skilled person takes a skill seat first. That never makes a rota impossible.
    work.sort((a, b) => Number(hasSkill(b.person, b.shift)) - Number(hasSkill(a.person, a.shift)));
    for (const { person, shift } of work) {
      if (!free[(person * D + d) * S + shift]) contradiction = true;
      const slot = slots[slotAt.get(d * S + shift) ?? -1];
      const seat = slot?.seats.find(
        (x) => fixed[x] === -1 && (!seats[x]!.needsSkill || hasSkill(person, shift)),
      );
      if (seat !== undefined) fixed[seat] = person;
      else if (on(`cover|${d}|${shift}`)) contradiction = true;
      else extra.push({ person, day: d, shift });
    }
  });

  const eligible = new Uint8Array(seats.length * P);
  seats.forEach((x, i) => {
    for (let p = 0; p < P; p++) {
      const ok =
        fixed[i] === -1 &&
        !pinned[p * D + x.day] &&
        free[(p * D + x.day) * S + x.shift]! &&
        (!x.needsSkill || hasSkill(p, x.shift));
      eligible[i * P + p] = ok ? 1 : 0;
    }
  });

  const lastEnd = new Float64Array(P).fill(-Infinity);
  const runBefore = new Int32Array(P);
  if (on('history')) {
    const first = Date.parse(`${plan.start}T00:00:00Z`);
    plan.people.forEach((p, i) => {
      const past = plan.history.filter((h) => h.personId === p.id && h.date < plan.start);
      for (const h of past)
        lastEnd[i] = Math.max(lastEnd[i]!, shiftSpan(h.date, h, plan.timeZone).end);
      const worked = new Set(past.map((h) => Date.parse(`${h.date}T00:00:00Z`)));
      while (worked.has(first - (runBefore[i]! + 1) * 86_400_000)) runBefore[i]!++;
    });
  }

  return {
    P,
    D,
    S,
    seats,
    slots,
    eligible,
    fixed,
    pinned,
    extra,
    startAt,
    endAt,
    // Nobody can be in two places at once, even with the rest rule switched off.
    minRest: on('rest') ? plan.rules.minRestHours * 60 : 0,
    maxRun: on('run') ? plan.rules.maxConsecutiveDays : NO_LIMIT,
    weekCap: plan.people.map((p, i) => (on(`week|${i}`) ? (p.maxPerWeek ?? NO_LIMIT) : NO_LIMIT)),
    totalCap: plan.people.map((p, i) => (on(`total|${i}`) ? (p.maxTotal ?? NO_LIMIT) : NO_LIMIT)),
    lastEnd,
    runBefore,
    contradiction,
  };
}

/** Shifts last at most 24 h and rest is at most 72 h, so later days cannot clash. */
const REST_REACH = 5;

/** Who sits where. Keeps the counters that make "does this fit?" cheap to answer. */
export class State {
  /** person * D + day → shift, or -1 */
  readonly row: Int32Array;
  /** person * D + day → seat, or -1 */
  readonly seatAt: Int32Array;
  /** seat → person, or -1 */
  readonly occupant: Int32Array;
  readonly week: Int32Array;
  readonly total: Int32Array;
  /** False when the locked cells break a rule between themselves. */
  readonly consistent: boolean;
  private readonly weeks: number;

  constructor(readonly q: Problem) {
    this.weeks = Math.ceil(q.D / 7);
    this.row = new Int32Array(q.P * q.D).fill(-1);
    this.seatAt = new Int32Array(q.P * q.D).fill(-1);
    this.occupant = new Int32Array(q.seats.length).fill(-1);
    this.week = new Int32Array(q.P * this.weeks);
    this.total = new Int32Array(q.P);
    let ok = !q.contradiction;
    for (const { person, day, shift } of q.extra) {
      ok &&= this.fits(person, day, shift);
      this.#write(person, day, shift, -1);
    }
    q.fixed.forEach((person, seat) => {
      if (person < 0) return;
      const { day, shift } = q.seats[seat]!;
      ok &&= this.fits(person, day, shift);
      this.place(seat, person);
    });
    this.consistent = ok;
  }

  #write(p: number, day: number, shift: number, seat: number) {
    this.row[p * this.q.D + day] = shift;
    this.seatAt[p * this.q.D + day] = seat;
    this.week[p * this.weeks + Math.floor(day / 7)]!++;
    this.total[p]!++;
  }
  place(seat: number, p: number) {
    const { day, shift } = this.q.seats[seat]!;
    this.#write(p, day, shift, seat);
    this.occupant[seat] = p;
  }
  clear(seat: number) {
    const p = this.occupant[seat]!;
    const { day } = this.q.seats[seat]!;
    this.row[p * this.q.D + day] = -1;
    this.seatAt[p * this.q.D + day] = -1;
    this.occupant[seat] = -1;
    this.week[p * this.weeks + Math.floor(day / 7)]!--;
    this.total[p]!--;
  }

  /** The nearest worked day before (step -1) or after (step 1) that clashes on rest, or -1. */
  restClash(p: number, day: number, shift: number, step: -1 | 1): number {
    const { D, S, startAt, endAt, minRest } = this.q;
    for (let i = 1; i <= REST_REACH; i++) {
      const other = day + i * step;
      if (other < 0 || other >= D) return -1;
      const s = this.row[p * D + other]!;
      if (s < 0) continue;
      const gap =
        step < 0
          ? startAt[day * S + shift]! - endAt[other * S + s]!
          : startAt[other * S + s]! - endAt[day * S + shift]!;
      return gap < minRest ? other : -1;
    }
    return -1;
  }
  restedFromHistory(p: number, day: number, shift: number) {
    return this.q.startAt[day * this.q.S + shift]! - this.q.lastEnd[p]! >= this.q.minRest;
  }
  /** Days in a row, up to and next to `day`, on one side of it. */
  runLeft(p: number, day: number) {
    let n = 0;
    while (n < day && this.row[p * this.q.D + day - n - 1]! >= 0) n++;
    return n === day ? n + this.q.runBefore[p]! : n;
  }
  runRight(p: number, day: number) {
    let n = 0;
    while (day + n + 1 < this.q.D && this.row[p * this.q.D + day + n + 1]! >= 0) n++;
    return n;
  }
  weekFull(p: number, day: number) {
    return this.week[p * this.weeks + Math.floor(day / 7)]! >= this.q.weekCap[p]!;
  }

  /** Could this person add this shift and break no rule of their own? */
  fits(p: number, day: number, shift: number): boolean {
    return (
      this.row[p * this.q.D + day]! < 0 &&
      this.total[p]! < this.q.totalCap[p]! &&
      !this.weekFull(p, day) &&
      this.restClash(p, day, shift, -1) < 0 &&
      this.restClash(p, day, shift, 1) < 0 &&
      this.restedFromHistory(p, day, shift) &&
      this.runLeft(p, day) + 1 + this.runRight(p, day) <= this.q.maxRun
    );
  }
  canSit(p: number, seat: number): boolean {
    const x = this.q.seats[seat]!;
    return this.q.eligible[seat * this.q.P + p] === 1 && this.fits(p, x.day, x.shift);
  }
  gaps(): number[] {
    const out: number[] = [];
    this.occupant.forEach((p, seat) => {
      if (p < 0) out.push(seat);
    });
    return out;
  }
}
