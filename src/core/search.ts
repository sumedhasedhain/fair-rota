import type { State } from './problem';
import type { Random } from './random';

/** Fills seats one by one, hardest first, each time with the least loaded person who fits. */
export function construct(st: State, rng: Random) {
  const { P, seats } = st.q;
  const order = st
    .gaps()
    .map((seat) => {
      let n = 0;
      for (let p = 0; p < P; p++) n += st.q.eligible[seat * P + p]!;
      return { seat, day: seats[seat]!.day, n, tie: rng.next() };
    })
    .sort((a, b) => a.day - b.day || a.n - b.n || a.tie - b.tie);
  for (const { seat } of order) {
    let best = -1;
    let bestLoad = Infinity;
    for (let p = 0; p < P; p++) {
      if (!st.canSit(p, seat)) continue;
      const load = st.total[p]! + rng.next();
      if (load < bestLoad) [best, bestLoad] = [p, load];
    }
    if (best >= 0) st.place(seat, best);
  }
}

/** Seats `p` in `seat`, sending home whatever clashes. Returns the emptied seats, or null. */
function force(st: State, seat: number, p: number, rng: Random): number[] | null {
  const { q } = st;
  const { day, shift } = q.seats[seat]!;
  if (!q.eligible[seat * q.P + p] || !st.restedFromHistory(p, day, shift)) return null;
  const emptied: number[] = [];
  const undo = () => {
    for (const s of emptied) st.place(s, p);
    return null;
  };
  const drop = (d: number) => {
    const s = st.seatAt[p * q.D + d]!;
    if (s < 0 || q.fixed[s]! >= 0) return false;
    st.clear(s);
    emptied.push(s);
    return true;
  };
  const dropOneOf = (from: number, to: number) => {
    const days: number[] = [];
    for (let d = Math.max(0, from); d < Math.min(q.D, to); d++) {
      const s = st.seatAt[p * q.D + d]!;
      if (d !== day && s >= 0 && q.fixed[s]! < 0) days.push(d);
    }
    return days.length > 0 && drop(days[rng.below(days.length)]!);
  };
  if (st.row[p * q.D + day]! >= 0 && !drop(day)) return undo();
  for (const step of [-1, 1] as const)
    for (let d = st.restClash(p, day, shift, step); d >= 0; d = st.restClash(p, day, shift, step))
      if (!drop(d)) return undo();
  for (;;) {
    const left = st.runLeft(p, day);
    const right = st.runRight(p, day);
    if (left + 1 + right <= q.maxRun) break;
    if (!dropOneOf(day - left, day + right + 1)) return undo();
  }
  const week = Math.floor(day / 7) * 7;
  while (st.weekFull(p, day)) if (!dropOneOf(week, week + 7)) return undo();
  while (st.total[p]! >= q.totalCap[p]!) if (!dropOneOf(0, q.D)) return undo();
  st.place(seat, p);
  return emptied;
}

/**
 * Closes gaps by ejection: put someone in the gap, send home what clashes, repeat. Recent
 * moves are forbidden for a while so that it does not run in circles. No rule about a person
 * is ever broken on the way; only gaps remain. Leaves the best state found in `st`.
 */
export function repair(st: State, rng: Random, steps: number): boolean {
  const { q } = st;
  let best = st.occupant.slice();
  let bestGaps = st.gaps().length;
  const tabu = new Map<number, number>();
  for (let step = 0; step < steps && bestGaps > 0; step++) {
    const gaps = st.gaps();
    const seat = gaps[rng.below(gaps.length)]!;
    let choice = -1;
    let choiceScore = Infinity;
    for (let p = 0; p < q.P; p++) {
      const emptied = force(st, seat, p, rng);
      if (!emptied) continue;
      const banned = (tabu.get(seat * q.P + p) ?? -1) > step;
      const score =
        emptied.length +
        (banned && gaps.length - 1 + emptied.length >= bestGaps ? 100 : 0) +
        rng.next() * 0.9;
      if (score < choiceScore) [choice, choiceScore] = [p, score];
      st.clear(seat);
      for (const s of emptied) st.place(s, p);
    }
    if (choice < 0) continue;
    for (const s of force(st, seat, choice, rng)!)
      tabu.set(s * q.P + choice, step + 8 + rng.below(12));
    const now = st.gaps().length;
    if (now < bestGaps) [best, bestGaps] = [st.occupant.slice(), now];
  }
  restore(st, best);
  return bestGaps === 0;
}

export function restore(st: State, occupant: Int32Array) {
  st.occupant.forEach((p, seat) => {
    if (p >= 0) st.clear(seat);
  });
  occupant.forEach((p, seat) => {
    if (p >= 0) st.place(seat, p);
  });
}

export interface Goal {
  /** Weight per category, then the weight of requests. */
  weights: number[];
  requestWeight: number;
  /** person * categories + category → load to aim for in this rota (share minus carry-over). */
  target: Float64Array;
  /** seat * categories + category → 0 or 1 */
  burden: Uint8Array;
  requests: { day: number; off: boolean; shift: number }[][];
}

/**
 * Late-acceptance hill climbing (Burke and Bykov): a change is kept if the result is no worse
 * than now, or no worse than it was a fixed number of steps ago. It needs no exponentials, so
 * the same seed gives the same rota in every JavaScript engine.
 */
export function improve(
  st: State,
  goal: Goal,
  rng: Random,
  steps: number,
  onProgress: (done: number, cost: number) => void,
) {
  const { q } = st;
  const { P, D, seats, eligible } = q;
  const C = goal.weights.length;
  const load = new Int32Array(P * C);
  const seatLoad = (seat: number, p: number, sign: number) => {
    for (let c = 0; c < C; c++) load[p * C + c]! += sign * goal.burden[seat * C + c]!;
  };
  st.occupant.forEach((p, seat) => {
    if (p >= 0) seatLoad(seat, p, 1);
  });
  const costOf = (p: number) => {
    let cost = 0;
    for (let c = 0; c < C; c++) {
      const gap = load[p * C + c]! - goal.target[p * C + c]!;
      cost += goal.weights[c]! * gap * gap;
    }
    let refused = 0;
    for (const r of goal.requests[p]!) {
      const s = st.row[p * D + r.day]!;
      const hit = r.shift < 0 ? s >= 0 : s === r.shift;
      if (hit === r.off) refused++;
    }
    return cost + goal.requestWeight * refused * refused;
  };
  const cost = new Float64Array(P);
  for (let p = 0; p < P; p++) cost[p] = costOf(p);
  const sum = () => cost.reduce((a, b) => a + b, 0);

  const take = (seat: number) => {
    seatLoad(seat, st.occupant[seat]!, -1);
    st.clear(seat);
  };
  const give = (seat: number, p: number) => {
    seatLoad(seat, p, 1);
    st.place(seat, p);
  };
  /** Swaps who holds these seats between p and q. Returns false, unchanged, if a rule breaks. */
  const exchange = (p: number, mine: number[], r: number, theirs: number[]): boolean => {
    if (mine.some((s) => !eligible[s * P + r]) || theirs.some((s) => !eligible[s * P + p]))
      return false;
    mine.forEach(take);
    theirs.forEach(take);
    const given: number[] = [];
    let ok = true;
    for (const [list, to] of [
      [mine, r],
      [theirs, p],
    ] as const)
      for (const s of list) {
        if (ok && st.fits(to, seats[s]!.day, seats[s]!.shift)) {
          give(s, to);
          given.push(s);
        } else ok = false;
      }
    if (ok) return true;
    given.forEach(take);
    mine.forEach((s) => give(s, p));
    theirs.forEach((s) => give(s, r));
    return false;
  };
  const movable = seats.map((_, i) => i).filter((i) => q.fixed[i]! < 0);
  if (movable.length === 0 || P < 2) return;

  const held = (p: number, from: number, to: number) => {
    const out: number[] = [];
    for (let d = from; d < to; d++) {
      const s = st.seatAt[p * D + d]!;
      if (s >= 0 && q.fixed[s]! < 0) out.push(s);
    }
    return out;
  };

  let current = sum();
  let best = current;
  let bestOccupant = st.occupant.slice();
  const memory = new Float64Array(1000).fill(current);

  /** Tries one exchange; keeps it when the new cost is at most `limit`. */
  const attempt = (p: number, mine: number[], r: number, theirs: number[], limit: number) => {
    if (!exchange(p, mine, r, theirs)) return false;
    const [cp, cr] = [costOf(p), costOf(r)];
    const next = current - cost[p]! - cost[r]! + cp + cr;
    if (next <= limit) {
      cost[p] = cp;
      cost[r] = cr;
      current = next;
      return true;
    }
    mine.forEach(take);
    theirs.forEach(take);
    mine.forEach((s) => give(s, p));
    theirs.forEach((s) => give(s, r));
    return false;
  };

  for (let step = 0; step < steps; step++) {
    if (step % 20_000 === 0) onProgress(step / steps, best);
    const seat = movable[rng.below(movable.length)]!;
    const p = st.occupant[seat]!;
    const r = rng.below(P);
    if (r === p) continue;
    const day = seats[seat]!.day;
    const kind = rng.next();
    let mine = [seat];
    let theirs: number[];
    if (kind < 0.45) {
      theirs = held(r, day, day + 1);
    } else if (kind < 0.7) {
      const other = movable[rng.below(movable.length)]!;
      if (st.occupant[other] !== r) continue;
      theirs = [other];
    } else {
      const from = Math.max(0, day - rng.below(7));
      const to = Math.min(D, day + 1 + rng.below(7));
      mine = held(p, from, to);
      theirs = held(r, from, to);
    }
    const slot = step % memory.length;
    attempt(p, mine, r, theirs, Math.max(current, memory[slot]!));
    memory[slot] = current;
    if (current < best - 1e-9) {
      best = current;
      bestOccupant = st.occupant.slice();
    }
  }

  // Finish at a point where no single handover or same-day swap would help any more.
  st.occupant.forEach((p, seat) => {
    if (p >= 0) take(seat);
  });
  bestOccupant.forEach((p, seat) => {
    if (p >= 0) give(seat, p);
  });
  for (let p = 0; p < P; p++) cost[p] = costOf(p);
  current = sum();
  for (let again = true; again;) {
    again = false;
    for (const seat of movable)
      for (let r = 0; r < P; r++) {
        const p = st.occupant[seat]!;
        const day = seats[seat]!.day;
        if (r !== p && attempt(p, [seat], r, held(r, day, day + 1), current - 1e-9)) again = true;
      }
  }
  onProgress(1, current);
}
