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
  /** Why each one-step change that would meet the request is not allowed, and who it is about. */
  blocked: { why: string; names: string[] }[];
  /** People who could take it without breaking a rule, and how the score would change. */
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

const signature = (b: Broken) => `${b.rule}|${b.message}`;

/** The first hard rule that `next` breaks and `plan` does not. */
export function newlyBroken(before: ReadonlySet<string>, next: Plan): Broken | undefined {
  return findBroken(next).find((b) => !before.has(signature(b)));
}
export const brokenSet = (plan: Plan) => new Set(findBroken(plan).map(signature));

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
 * Explains one refusal by trying every one-step change that would meet the request. It says
 * nothing about longer chains of swaps.
 */
export function whyRefused(plan: Plan, { person, request }: Refused): Why {
  const before = brokenSet(plan);
  const score = unfairness(plan);
  const blocked = new Map<string, string[]>();
  const possible: Why['possible'] = [];
  const key = (p: Person) => cell(request, p);
  const without = (gone: string) =>
    Object.fromEntries(Object.entries(plan.rota).filter(([k]) => k !== gone));
  const block = (why: string, name: string) =>
    blocked.set(why, [...(blocked.get(why) ?? []), name]);
  const attempt = (q: Person, rota: Plan['rota']) => {
    const name = q.name;
    const next = { ...plan, rota };
    const broken = newlyBroken(before, next);
    if (!broken)
      possible.push({
        name,
        change: unfairness(next) - score,
        losesRequest: requestsInPlan(plan, q).some((r) => isMet(plan, q, r) && !isMet(next, q, r)),
      });
    else if (broken.personId === person.id) block(`${person.name} ${WHY[broken.rule]}`, name);
    else block(WHY[broken.rule], name);
  };
  const mine = plan.rota[key(person)];
  const others = plan.people.filter((q) => q.id !== person.id);
  if (plan.locked.includes(key(person))) block('the cell is locked', person.name);
  else if (request.kind === 'off') {
    for (const q of others) {
      if (plan.locked.includes(key(q))) block('locked that day', q.name);
      else if (plan.rota[key(q)] !== undefined) block('already working that day', q.name);
      else attempt(q, { ...without(key(person)), [key(q)]: mine! });
    }
  } else {
    for (const q of others) {
      const theirs = plan.rota[key(q)];
      if (theirs === undefined || (request.shiftId !== null && theirs !== request.shiftId))
        continue;
      if (plan.locked.includes(key(q))) block('locked that day', q.name);
      else
        attempt(q, {
          ...without(key(q)),
          [key(person)]: theirs,
          ...(mine ? { [key(q)]: mine } : {}),
        });
    }
    if (blocked.size + possible.length === 0)
      block('nobody works that shift that day', person.name);
  }
  return {
    blocked: [...blocked].map(([why, names]) => ({ why, names })),
    possible: possible.sort((a, b) => a.change - b.change),
  };
}
