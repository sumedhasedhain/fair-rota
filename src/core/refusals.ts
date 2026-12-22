import { isMet, requestsInPlan, unfairness } from './fairness';
import { findBroken, type Broken, type Rule } from './rules';
import { showDate } from './time';
import { cellKey, type Person, type Plan, type Request } from './types';

export interface Refusal {
  person: Person;
  request: Request;
  what: string;
  /** Why the change cannot be made at all, or for each colleague why they cannot trade. */
  blocked: { why: string; names: string[] }[];
  /** People who could take it without breaking a rule, and how the score would change. */
  possible: { name: string; change: number }[];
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

/**
 * Explains each request that was not met, by trying every one-step change that would meet it.
 * It says nothing about longer chains of swaps.
 */
export function refusals(plan: Plan): Refusal[] {
  const before = brokenSet(plan);
  const score = unfairness(plan);
  const shiftName = (id: string) => plan.shifts.find((s) => s.id === id)?.name ?? id;
  const without = (cell: string) =>
    Object.fromEntries(Object.entries(plan.rota).filter(([k]) => k !== cell));
  const out: Refusal[] = [];
  for (const person of plan.people)
    for (const request of requestsInPlan(plan, person)) {
      if (isMet(plan, person, request)) continue;
      const blocked = new Map<string, string[]>();
      const possible: Refusal['possible'] = [];
      const key = (p: Person) => cellKey(request.date, p.id);
      const block = (why: string, name: string) =>
        blocked.set(why, [...(blocked.get(why) ?? []), name]);
      const attempt = (name: string, rota: Plan['rota'], who = '') => {
        const next = { ...plan, rota };
        const broken = newlyBroken(before, next);
        if (broken) {
          const other = broken.personId === person.id && name !== person.name;
          block(other ? `${person.name} ${WHY[broken.rule]}` : WHY[broken.rule], name);
        } else possible.push({ name: name + who, change: unfairness(next) - score });
      };
      const mine = plan.rota[key(person)];
      if (plan.locked.includes(key(person))) block('the cell is locked', person.name);
      else if (request.kind === 'off') {
        for (const q of plan.people) {
          if (q.id === person.id) continue;
          if (plan.locked.includes(key(q))) block('locked that day', q.name);
          else if (plan.rota[key(q)] !== undefined) block('already working that day', q.name);
          else {
            const rest = without(key(person));
            attempt(q.name, { ...rest, [key(q)]: mine! });
          }
        }
      } else {
        const wanted = plan.shifts.filter(
          (s) => request.shiftId === null || s.id === request.shiftId,
        );
        for (const s of wanted)
          for (const q of plan.people) {
            if (q.id === person.id || plan.rota[key(q)] !== s.id) continue;
            if (plan.locked.includes(key(q))) block('locked that day', q.name);
            else {
              const rest = without(key(q));
              attempt(q.name, {
                ...rest,
                [key(person)]: s.id,
                ...(mine ? { [key(q)]: mine } : {}),
              });
            }
          }
        if (blocked.size + possible.length === 0)
          block('nobody works that shift that day', person.name);
      }
      const shift = request.shiftId === null ? '' : `${shiftName(request.shiftId)} `;
      out.push({
        person,
        request,
        what:
          request.kind === 'off'
            ? `asked ${shift ? `for no ${shift}` : 'to be off '}on ${showDate(request.date)}, and works ${shiftName(mine ?? '')}`
            : `asked to work ${shift}on ${showDate(request.date)}, and ${mine ? `works ${shiftName(mine)}` : 'is off'}`,
        blocked: [...blocked].map(([why, names]) => ({ why, names })),
        possible: possible.sort((a, b) => a.change - b.change),
      });
    }
  return out;
}
