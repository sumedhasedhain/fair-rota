import { isMet, requestsInPlan, unfairness } from './fairness';
import { findBroken, type Broken, type Rule } from './rules';
import { showDate } from './time';
import { cellKey, type Person, type Plan, type Request } from './types';

export interface Refused {
  person: Person;
  request: Request;
  what: string;
}
export interface Why {
  /** Which trades were tried, in words. Nothing else was. */
  tried: string;
  /** Why each of those trades is not allowed, and who it is with. */
  blocked: { why: string; names: string[] }[];
  /** People who could trade without breaking a rule, and how the score would change. The person who
   * asked is listed when no trade is needed. */
  possible: { name: string; change: number; losesRequest: boolean }[];
}

const WHY: Record<Rule, string> = {
  cover: 'would leave a gap in cover',
  skill: 'would leave the shift without the skill it needs',
  leave: 'on leave',
  offDay: 'never works that day',
  rest: 'would not get enough rest',
  consecutive: 'would work too many days in a row',
  weekCap: 'at the weekly limit',
  totalCap: 'at the limit for this rota',
};

/** How badly each rule is broken, by the key of the fault. */
export function severity(broken: Broken[]): Map<string, number> {
  const out = new Map<string, number>();
  for (const b of broken) out.set(b.key, (out.get(b.key) ?? 0) + b.amount);
  return out;
}

/** The faults that are new or worse than before. One that was there already does not count. */
export function newlyBroken(before: ReadonlyMap<string, number>, after: Broken[]): Broken[] {
  const now = severity(after);
  return after.filter((b) => now.get(b.key)! > (before.get(b.key) ?? 0));
}

const cell = (request: Request, p: Person) => cellKey(request.date, p.id);

/** Every request in the rota's dates that was not met. */
export function refused(plan: Plan): Refused[] {
  const nameOf = (id: string) => plan.shifts.find((s) => s.id === id)?.name ?? id;
  return plan.people.flatMap((person) =>
    requestsInPlan(plan, person)
      .filter((request) => !isMet(plan, person, request))
      .map((request) => {
        const mine = plan.rota[cell(request, person)];
        const shift = request.shiftId === null ? null : nameOf(request.shiftId);
        const on = showDate(request.date);
        const what =
          request.kind === 'off'
            ? `asked ${shift ? `for no ${shift}` : 'to be off'} on ${on}, and works ${nameOf(mine ?? '')}`
            : `asked to work ${shift ? `${shift} ` : ''}on ${on}, and ${mine ? `works ${nameOf(mine)}` : 'is off'}`;
        return { person, request, what };
      }),
  );
}

/**
 * Explains one refusal. For every colleague it exchanges the two cells of that day, which covers
 * handing the shift over and swapping two shifts, and checks the result with the validator. It
 * also tries the change on its own, for a day that has too many or too few people. Longer chains
 * and trades across days are not tried, and `tried` says so.
 */
export function whyRefused(plan: Plan, { person, request }: Refused): Why {
  const before = severity(findBroken(plan));
  const score = unfairness(plan);
  const blocked = new Map<string, string[]>();
  const possible: Why['possible'] = [];
  const mineKey = cell(request, person);
  const mine = plan.rota[mineKey];
  const nameOf = (id: string) => plan.shifts.find((s) => s.id === id)?.name ?? id;
  const block = (why: string, name: string) =>
    blocked.set(why, [...(blocked.get(why) ?? []), name]);
  const withCells = (cells: [string, string | undefined][]): Plan => {
    const rota = { ...plan.rota };
    for (const [key, shiftId] of cells)
      if (shiftId === undefined) Reflect.deleteProperty(rota, key);
      else rota[key] = shiftId;
    return { ...plan, rota };
  };
  const allow = (q: Person, next: Plan) => {
    possible.push({
      name: q.name,
      change: unfairness(next) - score,
      losesRequest: requestsInPlan(plan, q).some((r) => isMet(plan, q, r) && !isMet(next, q, r)),
    });
  };

  if (plan.locked.includes(mineKey)) {
    block('the cell is locked', person.name);
    return { tried: 'No trade was tried.', blocked: groups(blocked), possible };
  }

  const alone =
    request.kind === 'off'
      ? [undefined]
      : plan.shifts
          .filter((s) => request.shiftId === null || s.id === request.shiftId)
          .map((s) => s.id);
  const free = alone
    .map((id) => withCells([[mineKey, id]]))
    .find((next) => newlyBroken(before, findBroken(next)).length === 0);
  if (free) allow(person, free);

  for (const q of plan.people) {
    if (q.id === person.id) continue;
    const key = cell(request, q);
    const theirs = plan.rota[key];
    const next = withCells([
      [mineKey, theirs],
      [key, mine],
    ]);
    if (!isMet(next, person, request)) {
      // Someone who does not work the wanted shift has nothing to give.
      if (request.kind === 'off')
        block(theirs === mine ? `on ${nameOf(mine!)} too` : 'already working that day', q.name);
    } else if (plan.locked.includes(key)) block('locked that day', q.name);
    else {
      const [broken] = newlyBroken(before, findBroken(next));
      if (!broken) allow(q, next);
      else if (broken.personId === person.id) block(`${person.name} ${WHY[broken.rule]}`, q.name);
      else block(WHY[broken.rule], q.name);
    }
  }
  if (blocked.size + possible.length === 0) block('nobody works that shift that day', person.name);

  const wanted = request.shiftId === null ? 'a shift' : nameOf(request.shiftId);
  const tried =
    request.kind === 'work'
      ? mine === undefined
        ? `Tried: each person who works ${wanted} that day giving it to ${person.name}.`
        : `Tried: each person who works ${wanted} that day swapping it for ${person.name}’s ${nameOf(mine)}.`
      : request.shiftId === null
        ? `Tried: each colleague who is off that day taking ${person.name}’s ${nameOf(mine!)}. Nobody can work two shifts in a day.`
        : `Tried: each colleague who is off that day taking ${person.name}’s ${wanted}, and each who works another shift that day swapping it for the ${wanted}.`;
  return {
    tried: `${tried} Not tried: trades between more than two people or across days.`,
    blocked: groups(blocked),
    possible: possible.sort((a, b) => a.change - b.change),
  };
}

const groups = (blocked: Map<string, string[]>) =>
  [...blocked].map(([why, names]) => ({ why, names }));
