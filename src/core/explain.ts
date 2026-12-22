import { decide, quickProof } from './exact';
import { relaxedFill } from './flow';
import { compile, ruleIds, State } from './problem';
import { hours, planDates, WEEKDAYS } from './rules';
import { addDays, showDate, shiftSpan, showRange, touchesNextDay, weekday } from './time';
import { cellKey, type Plan, type Shift } from './types';

export type ReasonKind = 'work' | 'person' | 'rule' | 'lock';
export interface Reason {
  id: string;
  kind: ReasonKind;
  text: string;
}
export interface Conflict {
  headline: string;
  reasons: Reason[];
  /** Facts that are not rules anyone can relax here, such as who has a skill. */
  notes: string[];
  /** True when dropping any single reason was shown to clear this clash. */
  minimal: boolean;
}

const SCAN_NODES = 1000;
const NODES = 4000;
const REPAIR = 150;

type Test = (active: ReadonlySet<string>) => 'possible' | 'impossible' | 'unknown';

/**
 * Deletion filter: drop rules, in halving chunks, for as long as what is left is still proven
 * impossible. Whatever survives a test on its own is needed.
 */
export function minimise(ids: string[], test: Test): { ids: string[]; minimal: boolean } {
  let keep = ids;
  for (let size = Math.ceil(ids.length / 2); size > 1; size = Math.ceil(size / 2)) {
    for (let i = 0; i < keep.length;) {
      const without = [...keep.slice(0, i), ...keep.slice(i + size)];
      if (test(new Set(without)) === 'impossible') keep = without;
      else i += size;
    }
  }
  let minimal = true;
  for (let i = 0; i < keep.length;) {
    const without = [...keep.slice(0, i), ...keep.slice(i + 1)];
    const answer = test(new Set(without));
    if (answer === 'impossible') keep = without;
    else {
      if (answer === 'unknown') minimal = false;
      i++;
    }
  }
  return { ids: keep, minimal };
}

/** Only the cover of days from..to, and every other rule. */
function within(ids: string[], from: number, to: number) {
  return new Set(
    ids.filter((id) => {
      if (!/^(cover|skill|lock)\|/.test(id)) return true;
      const d = Number(id.split('|')[1]);
      return d >= from && d < to;
    }),
  );
}

/**
 * Finds a small set of rules that cannot all hold, or null when it cannot prove that there is
 * one. Looks at single days first, then longer stretches, because a clash on one day is easier
 * to understand than one spread over eight weeks.
 */
export function explain(plan: Plan): Conflict | null {
  const ids = ruleIds(plan);
  const days = plan.weeks * 7;
  const test: Test = (active) => decide(compile(plan, active), NODES, REPAIR).answer;
  const scan = (active: ReadonlySet<string>) =>
    decide(compile(plan, active), SCAN_NODES, REPAIR).answer === 'impossible';
  const quick = (active: ReadonlySet<string>) => quickProof(compile(plan, active)).impossible;

  let start: Set<string> | null = null;
  const longest = Math.min(days, Math.max(7, plan.rules.maxConsecutiveDays + 2));
  search: for (const prove of [quick, scan])
    for (let size = 1; size <= longest; size++)
      for (let from = 0; from + size <= days; from++) {
        const some = within(ids, from, from + size);
        if (prove(some)) {
          start = some;
          break search;
        }
      }
  // Weekly and overall limits only show up over longer stretches.
  if (!start && quick(new Set(ids))) start = new Set(ids);
  if (!start && test(new Set(ids)) === 'impossible') start = new Set(ids);
  if (!start) return null;
  const { ids: core, minimal } = minimise([...start], test);
  return describe(plan, core, minimal);
}

/** For a plan already proven impossible, but only by a long search over every rule at once. */
export function explainAll(plan: Plan, nodes: number): Conflict | null {
  const test: Test = (active) => decide(compile(plan, active), nodes, REPAIR).answer;
  const all = ruleIds(plan);
  if (test(new Set(all)) !== 'impossible') return null;
  const { ids, minimal } = minimise(all, test);
  return describe(plan, ids, minimal);
}

/** Says when a shift reaches into the next day, because leave on that day then matters. */
const until = (date: string, s: Shift) =>
  touchesNextDay(s) ? ` (until ${showDate(addDays(date, 1))}, ${s.end})` : '';

const MOST_NOTES = 5;

/**
 * Pairs of shifts in the clash that one person cannot both work. That nobody can be in two places
 * is not a rule anyone can switch off, so it is never among the reasons and has to be said here.
 */
function clashesInTime(plan: Plan, core: string[]): string[] {
  const dates = planDates(plan);
  const named = new Map<
    string,
    { date: string; name: string; start: number; end: number; shift: Shift }
  >();
  const add = (date: string, shift: Shift) =>
    named.set(`${date}|${shift.id}`, {
      date,
      name: `${shift.name} on ${showDate(date)}`,
      shift,
      ...shiftSpan(date, shift, plan.timeZone),
    });
  for (const id of core) {
    const [type, a, b] = id.split('|');
    const date = dates[Number(a)]!;
    if (type === 'cover' || type === 'skill') add(date, plan.shifts[Number(b)]!);
    if (type === 'lock') {
      const id = plan.rota[cellKey(date, plan.people[Number(b)]!.id)];
      const shift = plan.shifts.find((s) => s.id === id);
      if (shift) add(date, shift);
    }
  }
  const rest = plan.rules.minRestHours;
  const also = (gap: number) =>
    gap < rest * 60 && !core.includes('rest')
      ? ` The rule of ${rest} h of rest forbids it as well.`
      : '';
  const list = [...named.values()].sort((a, b) => a.start - b.start);
  const out: string[] = [];
  for (const a of list)
    for (const b of list) {
      if (b.date <= a.date) continue;
      const gap = b.start - a.end;
      if (gap < 0)
        out.push(
          `${a.name} ends at ${a.shift.end}${touchesNextDay(a.shift) ? ` on ${showDate(addDays(a.date, 1))}` : ''}, after ${b.name} has started at ${b.shift.start}, so nobody can work both.${also(gap)}`,
        );
      else if (gap < rest * 60 && core.includes('rest'))
        out.push(`Between ${a.name} and ${b.name} there are only ${hours(gap)} of rest.`);
    }
  if (core.includes('history'))
    for (const h of plan.history) {
      const person = plan.people.find((p) => p.id === h.personId);
      const end = shiftSpan(h.date, h, plan.timeZone).end;
      for (const b of list) {
        const gap = b.start - end;
        if (
          person &&
          h.date < plan.start &&
          (gap < 0 || (gap < rest * 60 && core.includes('rest')))
        )
          out.push(
            gap < 0
              ? `${person.name}’s shift of ${showDate(h.date)} in the previous rota ends after ${b.name} has started.${also(gap)}`
              : `After ${person.name}’s shift of ${showDate(h.date)} in the previous rota there are only ${hours(gap)} of rest before ${b.name}.`,
          );
      }
    }
  return out.length > MOST_NOTES
    ? [
        ...out.slice(0, MOST_NOTES),
        `And ${out.length - MOST_NOTES} more pairs of shifts like these.`,
      ]
    : out;
}

function describe(plan: Plan, core: string[], minimal: boolean): Conflict {
  const dates = planDates(plan);
  const reasons: Reason[] = [];
  const notes: string[] = [];
  const covers = core.filter((id) => id.startsWith('cover|') || id.startsWith('skill|'));
  const name = (i: string) => plan.people[Number(i)]!.name;
  let places = 0;
  const at = (id: string) => {
    const [, d, s] = id.split('|');
    return { date: dates[Number(d)]!, shift: plan.shifts[Number(s)]! };
  };

  for (const id of core) {
    const [type, a, b] = id.split('|') as [string, string, string];
    const add = (kind: ReasonKind, text: string) => reasons.push({ id, kind, text });
    if (type === 'cover') {
      const { date, shift } = at(id);
      const need = shift.need[weekday(date)]!;
      places += need;
      add(
        'work',
        `${shift.name} on ${showDate(date)}${until(date, shift)} needs ${need === 0 ? 'nobody' : need === 1 ? '1 person' : `${need} people`}`,
      );
    } else if (type === 'skill') {
      const { date, shift } = at(id);
      const n = Math.min(shift.skilled, shift.need[weekday(date)]!);
      if (!core.includes(`cover|${a}|${b}`)) places += n;
      add(
        'work',
        `${shift.name} on ${showDate(date)}${until(date, shift)} needs ${n} with “${shift.skill}”`,
      );
    } else if (type === 'rest') {
      add('rule', `Everyone needs ${plan.rules.minRestHours} h of rest between shifts`);
    } else if (type === 'run') {
      add('rule', `Nobody works more than ${plan.rules.maxConsecutiveDays} days in a row`);
    } else if (type === 'history') {
      add('rule', 'Shifts at the end of the previous rota count towards rest and days in a row');
    } else if (type === 'week') {
      const p = plan.people[Number(a)]!;
      add('person', `${p.name} works at most ${p.maxPerWeek} shifts a week`);
    } else if (type === 'total') {
      const p = plan.people[Number(a)]!;
      add('person', `${p.name} works at most ${p.maxTotal} shifts in this rota`);
    } else if (type === 'off') {
      const p = plan.people[Number(a)]!;
      add('person', `${p.name} never works on ${p.offDays.map((d) => WEEKDAYS[d]).join(', ')}`);
    } else if (type === 'leave') {
      const l = plan.people[Number(a)]!.leave[Number(b)]!;
      add('person', `${name(a)} is on leave, ${showRange(l.from, l.to)}`);
    } else {
      const date = dates[Number(a)]!;
      const shift = plan.shifts.find(
        (s) => s.id === plan.rota[cellKey(date, plan.people[Number(b)]!.id)],
      );
      add(
        'lock',
        `${name(b)} is locked to ${shift ? shift.name : 'a day off'} on ${showDate(date)}`,
      );
    }
  }

  for (const skill of new Set(
    core.filter((id) => id.startsWith('skill|')).map((id) => at(id).shift.skill!),
  )) {
    const have = plan.people.filter((p) => p.skills.includes(skill)).map((p) => p.name);
    notes.push(
      have.length === 0
        ? `Nobody has the skill “${skill}”.`
        : `Only ${have.join(', ')} ${have.length === 1 ? 'has' : 'have'} the skill “${skill}”.`,
    );
  }
  notes.push(...clashesInTime(plan, core));
  notes.push(
    `There ${plan.people.length === 1 ? 'is 1 person' : `are ${plan.people.length} people`} in the plan, and each works at most one shift a day.`,
  );

  const covered = [...new Set(covers.map((id) => at(id).date))].sort();
  const when = covered.length > 0 ? showRange(covered[0]!, covered.at(-1)!) : '';
  const headline =
    covers.length === 0
      ? 'The locked cells break the rules on their own.'
      : covers.every((id) => at(id).shift.need[weekday(at(id).date)] === 0)
        ? `Someone is locked to a shift that does not run on ${when}.`
        : `${places === 1 ? 'One place' : `${places} places`} on ${when} cannot ${places === 1 ? '' : 'all '}be filled without breaking a rule.`;
  // A plain count is often the whole story: 401 places, but limits that add up to 400.
  if (places > 1) {
    const q = compile(plan, new Set(core));
    const st = new State(q);
    if (st.consistent) {
      let most = relaxedFill(st, null).value;
      for (let offset = 0; offset <= q.maxRun && q.maxRun < q.D; offset++)
        most = Math.min(most, relaxedFill(st, offset).value);
      const open = st.gaps().length;
      if (most < open)
        notes.unshift(
          `Under these rules at most ${places - (open - most)} of the ${places} places can be filled.`,
        );
    }
  }
  return { headline, reasons, notes, minimal };
}
