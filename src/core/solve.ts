import { exhaust, quickProof } from './exact';
import { explain, explainAll, type Conflict } from './explain';
import { burden, fairShares, zero } from './fairness';
import { relaxedFill } from './flow';
import { compile, State, type Problem } from './problem';
import { Random } from './random';
import { findBroken, planDates } from './rules';
import { construct, improve, repair, type Goal } from './search';
import { dayNumber } from './time';
import { CATEGORIES, cellKey, type Plan } from './types';

export type Rota = Record<string, string>;
export type Outcome =
  /** Every hard rule holds. Checked by the independent validator. */
  | { status: 'solved'; rota: Rota }
  /** Proven: no rota can keep every rule. */
  | { status: 'impossible'; conflict: Conflict; partial: Rota; gaps: number }
  /** Neither found nor disproved within the step budget. */
  | { status: 'unknown'; partial: Rota; gaps: number };

export type Progress = (stage: 'search' | 'explain' | 'improve', done: number) => void;

const EXHAUST_NODES = 30_000;

/** Same plan and same seed, same rota: every limit below counts steps, never time. */
export function solve(plan: Plan, onProgress: Progress = () => undefined): Outcome {
  const q = compile(plan);
  const rng = new Random(plan.seed);
  onProgress('search', 0);
  const { impossible, state: flowState } = quickProof(q);
  let st = new State(q);
  let found = false;
  if (st.consistent) {
    construct(st, rng);
    // When a gap is certain, a short repair is enough for the partial rota.
    found = repair(st, rng, impossible ? 1500 : 6000);
    if (!found && !impossible) {
      const second = flowState;
      if (relaxedFill(second, null).open > 0) construct(second, rng);
      found = repair(second, rng, 20_000);
      if (second.gaps().length < st.gaps().length) st = second;
    }
  }
  if (!found) {
    onProgress('explain', 0);
    let conflict = explain(plan);
    if (!conflict) {
      const last = exhaust(q, EXHAUST_NODES);
      if (last.answer === 'possible') {
        st = last.state!;
        found = true;
      } else if (last.answer === 'impossible') conflict = explainAll(plan, EXHAUST_NODES);
    }
    if (!found) {
      const partial = toRota(plan, st);
      const gaps = st.gaps().length;
      return conflict
        ? { status: 'impossible', conflict, partial, gaps }
        : { status: 'unknown', partial, gaps };
    }
  }
  improve(st, goalOf(plan, q), rng, Math.min(900_000, 20_000 + q.seats.length * 4000), (done) =>
    onProgress('improve', done),
  );
  const rota = toRota(plan, st);
  const broken = findBroken({ ...plan, rota });
  // A bug in the solver must never reach the user as a finished rota.
  if (broken.length > 0) throw new Error(`Solver check failed: ${broken[0]!.message}`);
  return { status: 'solved', rota };
}

function toRota(plan: Plan, st: State): Rota {
  const dates = planDates(plan);
  const rota: Rota = {};
  // Contradictory locks are kept as they are, so that the grid shows what clashes.
  if (!st.consistent) {
    for (const key of plan.locked) if (plan.rota[key]) rota[key] = plan.rota[key];
    return rota;
  }
  st.row.forEach((shift, i) => {
    if (shift < 0) return;
    const person = plan.people[Math.floor(i / st.q.D)]!;
    rota[cellKey(dates[i % st.q.D]!, person.id)] = plan.shifts[shift]!.id;
  });
  return rota;
}

export function goalOf(plan: Plan, q: Problem): Goal {
  const dates = planDates(plan);
  const C = CATEGORIES.length;
  const burdens = new Uint8Array(q.seats.length * C);
  const sum = zero();
  q.seats.forEach((x, i) => {
    const b = burden(plan, dates[x.day]!, plan.shifts[x.shift]!.night);
    CATEGORIES.forEach((c, j) => {
      burdens[i * C + j] = b[c];
      sum[c] += b[c];
    });
  });
  const target = new Float64Array(q.P * C);
  fairShares(plan, sum).forEach((share, p) =>
    CATEGORIES.forEach((c, j) => {
      target[p * C + j] = share[c] - plan.people[p]!.carry[c];
    }),
  );
  const first = dayNumber(plan.start);
  return {
    weights: CATEGORIES.map((c) => plan.weights[c]),
    requestWeight: plan.weights.requests,
    target,
    burden: burdens,
    requests: plan.people.map((p) =>
      p.requests
        .map((r) => ({
          day: dayNumber(r.date) - first,
          off: r.kind === 'off',
          shift: r.shiftId === null ? -1 : plan.shifts.findIndex((s) => s.id === r.shiftId),
        }))
        .filter((r) => r.day >= 0 && r.day < q.D),
    ),
  };
}
