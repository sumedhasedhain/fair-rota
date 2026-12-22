import * as fc from 'fast-check';
import { emptyPlan, newPerson } from '../src/core/sample';
import { findBroken, planDates } from '../src/core/rules';
import { addDays, weekday } from '../src/core/time';
import { cellKey, type Plan, type Shift } from '../src/core/types';

export const START = '2026-03-02'; // a Monday

export const shift = (
  id: string,
  start: string,
  end: string,
  more: Partial<Shift> = {},
): Shift => ({
  id,
  name: id[0]!.toUpperCase() + id.slice(1),
  code: id[0]!.toUpperCase(),
  start,
  end,
  night: false,
  need: [1, 1, 1, 1, 1, 1, 1],
  skill: null,
  skilled: 0,
  ...more,
});

export function plan(people: string[], shifts: Shift[], more: Partial<Plan> = {}): Plan {
  return {
    ...emptyPlan('test', START, 'UTC'),
    weeks: 1,
    people: people.map((n) => newPerson(n.toLowerCase(), n)),
    shifts,
    ...more,
  };
}

/** The same plan with only the rules in `active`, apart from cover, skill and locks. */
function relax(p: Plan, active: (id: string) => boolean): Plan {
  return {
    ...p,
    rules: {
      minRestHours: active('rest') ? p.rules.minRestHours : 0,
      maxConsecutiveDays: active('run') ? p.rules.maxConsecutiveDays : 99,
    },
    history: active('history') ? p.history : [],
    people: p.people.map((q, i) => ({
      ...q,
      maxPerWeek: active(`week|${i}`) ? q.maxPerWeek : null,
      maxTotal: active(`total|${i}`) ? q.maxTotal : null,
      offDays: active(`off|${i}`) ? q.offDays : [],
      leave: q.leave.filter((_, j) => active(`leave|${i}|${j}`)),
    })),
  };
}

/**
 * Tries every way to fill every slot, and calls `visit` for each complete rota that keeps the
 * active rules. Uses the validator only, nothing from the solver. Stops when visit returns true.
 */
export function bruteForce(
  original: Plan,
  visit: (rota: Record<string, string>) => boolean,
  active: (id: string) => boolean = () => true,
): boolean {
  const p = relax(original, active);
  const slots: { date: string; s: Shift; sizes: [number, number]; skilled: number }[] = [];
  const locks = new Map<string, string | undefined>();
  planDates(p).forEach((date, d) => {
    p.people.forEach((q, i) => {
      const key = cellKey(date, q.id);
      if (p.locked.includes(key) && active(`lock|${d}|${i}`)) locks.set(key, p.rota[key]);
    });
    p.shifts.forEach((s, k) => {
      const need = s.need[weekday(date)]!;
      const skilled = active(`skill|${d}|${k}`) && s.skill !== null ? Math.min(s.skilled, need) : 0;
      const locked = p.people.filter((q) => locks.get(cellKey(date, q.id)) === s.id).length;
      const cover = active(`cover|${d}|${k}`);
      if ((cover && need > 0) || skilled > 0 || locked > 0)
        slots.push({ date, s, sizes: cover ? [need, need] : [0, skilled + locked], skilled });
    });
  });
  const rota: Record<string, string> = {};
  const personal = () =>
    findBroken({ ...p, rota }).some((b) => b.rule !== 'cover' && b.rule !== 'skill');
  const go = (i: number): boolean => {
    const slot = slots[i];
    if (!slot) return visit({ ...rota });
    for (let mask = 0; mask < 1 << p.people.length; mask++) {
      const on = p.people.filter((_, j) => mask & (1 << j));
      if (on.length < slot.sizes[0] || on.length > slot.sizes[1]) continue;
      if (on.filter((q) => slot.s.skill && q.skills.includes(slot.s.skill)).length < slot.skilled)
        continue;
      const keys = p.people.map((q) => cellKey(slot.date, q.id));
      const fine = keys.every((key, j) => {
        const sits = (mask & (1 << j)) !== 0;
        if (locks.has(key)) return (locks.get(key) === slot.s.id) === sits;
        return !sits || rota[key] === undefined;
      });
      if (!fine) continue;
      on.forEach((q) => (rota[cellKey(slot.date, q.id)] = slot.s.id));
      const stop = !personal() && go(i + 1);
      on.forEach((q) => Reflect.deleteProperty(rota, cellKey(slot.date, q.id)));
      if (stop) return true;
    }
    return false;
  };
  return go(0);
}

/** null most of the time; `weight` out of 10 times a value. */
const rarely = <T>(weight: number, arb: fc.Arbitrary<T>) =>
  fc.oneof({ weight: 10 - weight, arbitrary: fc.constant(null) }, { weight, arbitrary: arb });

const week = (most: number, density: number) =>
  fc.array(
    fc.integer({ min: 0, max: 99 }).map((n) => (n < density ? 1 + (n % most) : 0)),
    { minLength: 7, maxLength: 7 },
  );

/** Small, tight one-week plans: about half of them have no solution. */
export const smallPlan: fc.Arbitrary<Plan> = fc
  .record({
    n: fc.constantFrom(2, 3, 4, 4),
    needs: fc.tuple(week(2, 26), week(2, 15)),
    skilled: fc.integer({ min: 0, max: 1 }),
    minRestHours: fc.constantFrom(0, 8, 11, 11, 24),
    maxConsecutiveDays: fc.constantFrom(1, 2, 3, 4, 5),
    people: fc.array(
      fc.record({
        skill: fc.boolean(),
        maxPerWeek: fc.constantFrom(null, null, 1, 2, 3),
        maxTotal: fc.constantFrom(null, null, 1, 2),
        offDays: fc.subarray([0, 1, 2, 3, 4, 5, 6], { maxLength: 1 }),
        leave: rarely(3, fc.tuple(fc.integer({ min: 0, max: 7 }), fc.integer({ min: 0, max: 2 }))),
        past: fc.integer({ min: 0, max: 3 }),
        lock: rarely(
          1,
          fc.tuple(fc.integer({ min: 0, max: 6 }), fc.constantFrom('', 'day', 'night')),
        ),
        wish: rarely(
          5,
          fc.tuple(
            fc.integer({ min: 0, max: 6 }),
            fc.constantFrom('off' as const, 'work' as const),
          ),
        ),
        carry: fc.integer({ min: 0, max: 3 }),
      }),
      { minLength: 4, maxLength: 4 },
    ),
  })
  .map((r) => {
    const p = plan(
      ['Ann', 'Ben', 'Cy', 'Dee'].slice(0, r.n),
      [
        shift('day', '08:00', '16:00', { need: r.needs[0], skill: 'Key', skilled: r.skilled }),
        shift('night', '22:00', '06:00', { need: r.needs[1], night: true }),
      ],
      { rules: { minRestHours: r.minRestHours, maxConsecutiveDays: r.maxConsecutiveDays } },
    );
    p.people.forEach((q, i) => {
      const x = r.people[i]!;
      q.skills = x.skill ? ['Key'] : [];
      q.maxPerWeek = x.maxPerWeek;
      q.maxTotal = x.maxTotal;
      q.offDays = x.offDays;
      q.carry.nights = x.carry;
      if (x.leave)
        q.leave = [
          { from: addDays(START, x.leave[0]), to: addDays(START, x.leave[0] + x.leave[1]) },
        ];
      for (let k = 1; k <= x.past; k++)
        p.history.push({ personId: q.id, date: addDays(START, -k), start: '22:00', end: '06:00' });
      if (x.wish)
        q.requests = [{ date: addDays(START, x.wish[0]), kind: x.wish[1], shiftId: null }];
      if (x.lock) {
        const key = cellKey(addDays(START, x.lock[0]), q.id);
        p.locked.push(key);
        if (x.lock[1]) p.rota[key] = x.lock[1];
      }
    });
    return p;
  });
