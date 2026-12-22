import { decide, quickProof } from './exact';
import { relaxedFill } from './flow';
import { compile, ruleIds, State } from './problem';
import { planDates, WEEKDAYS } from './rules';
import { addDays, showDate, showRange, touchesNextDay, weekday } from './time';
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
  notes.push(
    `There are ${plan.people.length} people in the plan, and each works at most one shift a day.`,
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
