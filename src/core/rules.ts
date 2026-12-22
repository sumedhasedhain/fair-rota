import {
  addDays,
  dayNumber,
  shiftSpan,
  showDate,
  showRange,
  touchesNextDay,
  weekday,
} from './time';
import { cellKey, type Plan, type Shift } from './types';

export type Rule =
  'cover' | 'skill' | 'leave' | 'offDay' | 'rest' | 'consecutive' | 'weekCap' | 'totalCap';

export interface Broken {
  rule: Rule;
  message: string;
  date: string;
  /** The same fault keeps its key while it gets better or worse, and `amount` says how bad it is. */
  key: string;
  amount: number;
  /** Cells to mark in the grid. Empty for a gap in cover. */
  cells: string[];
  shiftId?: string;
  personId?: string;
}

export const planDates = (plan: Pick<Plan, 'start' | 'weeks'>) =>
  Array.from({ length: plan.weeks * 7 }, (_, i) => addDays(plan.start, i));

export const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
export const hours = (minutes: number) => `${Math.round((minutes / 60) * 100) / 100} h`;

/**
 * Checks every hard rule, straight from the plan. The solver has its own, faster version of
 * these rules, so this one can catch a mistake in it: every rota it returns passes through here.
 */
export function findBroken(plan: Plan): Broken[] {
  const out: Broken[] = [];
  const dates = planDates(plan);
  const shifts = new Map(plan.shifts.map((s) => [s.id, s]));

  for (const date of dates) {
    for (const s of plan.shifts) {
      const need = s.need[weekday(date)]!;
      const on = plan.people.filter((p) => plan.rota[cellKey(date, p.id)] === s.id);
      const where = { date, shiftId: s.id };
      if (on.length !== need) {
        out.push({
          rule: 'cover',
          key: `cover|${date}|${s.id}|${on.length > need ? 'over' : 'under'}`,
          amount: Math.abs(on.length - need),
          message: `${s.name} on ${showDate(date)} has ${on.length} of ${need} people`,
          cells: on.length > need ? on.map((p) => cellKey(date, p.id)) : [],
          ...where,
        });
      }
      const wanted = s.skill === null ? 0 : Math.min(s.skilled, need);
      const skilled = on.filter((p) => s.skill !== null && p.skills.includes(s.skill)).length;
      if (skilled < wanted) {
        out.push({
          rule: 'skill',
          key: `skill|${date}|${s.id}`,
          amount: wanted - skilled,
          message: `${s.name} on ${showDate(date)} has ${skilled} of ${wanted} with “${s.skill}”`,
          cells: on.map((p) => cellKey(date, p.id)),
          ...where,
        });
      }
    }
  }

  for (const p of plan.people) {
    const worked: {
      date: string;
      past: boolean;
      name: string;
      span: { start: number; end: number };
    }[] = plan.history
      .filter((h) => h.personId === p.id && h.date < plan.start)
      .map((h) => ({
        date: h.date,
        past: true,
        name: 'the previous rota’s last shift',
        span: shiftSpan(h.date, h, plan.timeZone),
      }));
    const perWeek = new Map<number, string[]>();
    const add = (
      rule: Rule,
      date: string,
      /** Tells two faults of one rule apart. Runs of days share a key, because they split and join. */
      which: string | number,
      amount: number,
      message: string,
      cells = [cellKey(date, p.id)],
    ) =>
      out.push({
        rule,
        date,
        cells,
        personId: p.id,
        key: `${rule}|${p.id}|${which}`,
        amount,
        message: `${p.name}: ${message}`,
      });

    dates.forEach((date, i) => {
      const s = shifts.get(plan.rota[cellKey(date, p.id)] ?? '');
      if (!s) return;
      worked.push({ date, past: false, name: s.name, span: shiftSpan(date, s, plan.timeZone) });
      const week = Math.floor(i / 7);
      perWeek.set(week, [...(perWeek.get(week) ?? []), date]);
      const touched = daysTouched(date, s);
      const leave = p.leave.find((l) => touched.some((d) => d >= l.from && d <= l.to));
      if (leave)
        add(
          'leave',
          date,
          date,
          1,
          `${s.name} on ${showDate(date)} runs into leave, ${showRange(leave.from, leave.to)}`,
        );
      const off = touched.find((d) => p.offDays.includes(weekday(d)));
      if (off)
        add(
          'offDay',
          date,
          date,
          1,
          `${s.name} on ${showDate(date)} needs work on a ${WEEKDAYS[weekday(off)]}, which is never available`,
        );
    });
    worked.sort((a, b) => a.span.start - b.span.start);

    for (let i = 1; i < worked.length; i++) {
      const a = worked[i - 1]!;
      const b = worked[i]!;
      if (b.past) continue;
      const rest = b.span.start - a.span.end;
      if (rest < plan.rules.minRestHours * 60)
        add(
          'rest',
          b.date,
          `${a.date}|${b.date}`,
          plan.rules.minRestHours * 60 - rest,
          rest < 0
            ? `${b.name} on ${showDate(b.date)} starts before ${a.name} (${showDate(a.date)}) has ended`
            : `only ${hours(rest)} of rest before ${b.name} on ${showDate(b.date)}, after ${a.name} (${showDate(a.date)}); the rule is ${plan.rules.minRestHours} h`,
          a.past ? [cellKey(b.date, p.id)] : [cellKey(a.date, p.id), cellKey(b.date, p.id)],
        );
    }

    let run: string[] = [];
    const closeRun = () => {
      const inside = run.filter((d) => d >= plan.start);
      if (run.length > plan.rules.maxConsecutiveDays && inside.length > 0)
        add(
          'consecutive',
          inside[0]!,
          '',
          run.length - plan.rules.maxConsecutiveDays,
          `works ${run.length} days in a row, ${showRange(run[0]!, run.at(-1)!)}; the limit is ${plan.rules.maxConsecutiveDays}`,
          inside.map((d) => cellKey(d, p.id)),
        );
      run = [];
    };
    for (const date of new Set(worked.map((w) => w.date))) {
      if (run.length > 0 && dayNumber(date) !== dayNumber(run.at(-1)!) + 1) closeRun();
      run.push(date);
    }
    closeRun();

    for (const [week, days] of perWeek)
      if (p.maxPerWeek !== null && days.length > p.maxPerWeek)
        add(
          'weekCap',
          days[0]!,
          week,
          days.length - p.maxPerWeek,
          `${days.length} shifts in week ${week + 1}; the limit is ${p.maxPerWeek}`,
          days.map((d) => cellKey(d, p.id)),
        );
    const all = [...perWeek.values()].flat();
    if (p.maxTotal !== null && all.length > p.maxTotal)
      add(
        'totalCap',
        all[0]!,
        '',
        all.length - p.maxTotal,
        `${all.length} shifts in this rota; the limit is ${p.maxTotal}`,
        all.map((d) => cellKey(d, p.id)),
      );
  }
  return out;
}

export const daysTouched = (date: string, s: Pick<Shift, 'start' | 'end'>) =>
  touchesNextDay(s) ? [date, addDays(date, 1)] : [date];
