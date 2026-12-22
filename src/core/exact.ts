import { relaxedFill } from './flow';
import { State, type Problem } from './problem';
import { Random } from './random';
import { repair } from './search';

export type Answer = 'possible' | 'impossible' | 'unknown';
export interface Decision {
  answer: Answer;
  /** Set when the answer is "possible". */
  state?: State;
}

/** Tries to seat a whole filling. Leaves the seats that did not fit empty. */
export function seatAll(st: State, filling: [number, number][]): boolean {
  let all = true;
  for (const [seat, p] of filling) {
    if (st.canSit(p, seat)) st.place(seat, p);
    else all = false;
  }
  return all;
}

/** Proofs that need no search: locked cells that clash, and seats no flow can fill. */
export function quickProof(q: Problem): { impossible: boolean; state: State } {
  const state = new State(q);
  if (!state.consistent) return { impossible: true, state };
  const flow = relaxedFill(state, null);
  if (flow.value < flow.open) return { impossible: true, state };
  if (q.maxRun < q.D + Math.max(0, ...q.runBefore))
    for (let offset = 0; offset <= q.maxRun; offset++) {
      const f = relaxedFill(state, offset);
      if (f.value < f.open) return { impossible: true, state };
    }
  seatAll(state, flow.filling);
  return { impossible: false, state };
}

/**
 * Decides whether a rota exists. "Impossible" is always a proof and "possible" always comes
 * with a rota. When the step budget runs out the answer is "unknown", never a guess.
 */
export function decide(q: Problem, nodes: number, repairSteps: number): Decision {
  const quick = quickProof(q);
  if (quick.impossible) return { answer: 'impossible' };
  if (repair(quick.state, new Random(1), repairSteps))
    return { answer: 'possible', state: quick.state };
  return exhaust(q, nodes);
}

/** Depth-first search over whole shifts, skipping people who are interchangeable. */
export function exhaust(q: Problem, nodes: number): Decision {
  const st = new State(q);
  if (!st.consistent) return { answer: 'impossible' };
  const { P, D } = q;
  // People with the same fixed properties and the same days so far are interchangeable.
  const kind = new Map<string, number>();
  const kindOf = Array.from({ length: P }, (_, p) => {
    let key = `${q.weekCap[p]}|${q.totalCap[p]}|${q.lastEnd[p]}|${q.runBefore[p]}|`;
    for (let seat = 0; seat < q.seats.length; seat++) key += q.eligible[seat * P + p];
    if (!kind.has(key)) kind.set(key, kind.size);
    return kind.get(key)!;
  });
  const same = (a: number, b: number) => {
    if (kindOf[a] !== kindOf[b]) return false;
    for (let d = 0; d < D; d++) if (st.row[a * D + d] !== st.row[b * D + d]) return false;
    return true;
  };
  // A step costs more on a big problem, so it gets fewer. Counting time would lose repeatability.
  let left = Math.min(nodes, Math.ceil(20_000_000 / (q.seats.length * P + 1)));

  const pickSlot = (): number | null => {
    let choice: number | null = null;
    let least = Infinity;
    for (let i = 0; i < q.slots.length; i++) {
      const open = q.slots[i]!.seats.filter((s) => st.occupant[s]! < 0);
      if (open.length === 0) continue;
      let n = 0;
      for (let p = 0; p < P; p++) if (st.canSit(p, open[0]!)) n++;
      const slack = n - open.length;
      if (slack < least) [choice, least] = [i, slack];
    }
    return choice;
  };

  const solve = (): Answer => {
    if (--left < 0) return 'unknown';
    const flow = relaxedFill(st, null);
    if (flow.value < flow.open) return 'impossible';
    const before = st.occupant.slice();
    if (seatAll(st, flow.filling)) return 'possible';
    st.occupant.forEach((p, seat) => {
      if (p >= 0 && before[seat]! < 0) st.clear(seat);
    });
    const slot = pickSlot();
    if (slot === null) return 'possible';
    const open = q.slots[slot]!.seats.filter((s) => st.occupant[s]! < 0);
    return fill(open, 0, -1);
  };
  const fill = (open: number[], i: number, after: number): Answer => {
    if (i === open.length) return solve();
    if (--left < 0) return 'unknown';
    const seat = open[i]!;
    const tried: number[] = [];
    let result: Answer = 'impossible';
    for (let p = after + 1; p < P; p++) {
      if (!st.canSit(p, seat) || tried.some((t) => same(t, p))) continue;
      tried.push(p);
      st.place(seat, p);
      const next = open[i + 1];
      // Equal seats of one shift are filled in order of person, so each set is tried once.
      const sameSort =
        next !== undefined && q.seats[next]!.needsSkill === q.seats[seat]!.needsSkill;
      const answer = fill(open, i + 1, sameSort ? p : -1);
      if (answer === 'possible') return answer;
      st.clear(seat);
      if (answer === 'unknown') {
        result = 'unknown';
        if (left < 0) return result;
      }
    }
    return result;
  };
  const answer = solve();
  return answer === 'possible' ? { answer, state: st } : { answer };
}
