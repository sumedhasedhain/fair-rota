import type { State } from './problem';

/** Maximum flow, Dinic's algorithm, on small integer capacities. */
class Network {
  private readonly head: number[];
  private readonly next: number[] = [];
  readonly to: number[] = [];
  readonly cap: number[] = [];
  private level: Int32Array;
  private iter: Int32Array;
  constructor(nodes: number) {
    this.head = new Array<number>(nodes).fill(-1);
    this.level = new Int32Array(nodes);
    this.iter = new Int32Array(nodes);
  }
  edge(from: number, to: number, cap: number): number {
    const id = this.to.length;
    this.to.push(to, from);
    this.cap.push(cap, 0);
    this.next.push(this.head[from]!, this.head[to]!);
    this.head[from] = id;
    this.head[to] = id + 1;
    return id;
  }
  private bfs(source: number, sink: number) {
    this.level.fill(-1);
    this.level[source] = 0;
    const queue = [source];
    for (const v of queue)
      for (let e = this.head[v]!; e >= 0; e = this.next[e]!)
        if (this.cap[e]! > 0 && this.level[this.to[e]!]! < 0) {
          this.level[this.to[e]!] = this.level[v]! + 1;
          queue.push(this.to[e]!);
        }
    return this.level[sink]! >= 0;
  }
  private dfs(v: number, sink: number, limit: number): number {
    if (v === sink) return limit;
    for (; this.iter[v]! >= 0; this.iter[v] = this.next[this.iter[v]!]!) {
      const e = this.iter[v]!;
      const w = this.to[e]!;
      if (this.cap[e]! <= 0 || this.level[w] !== this.level[v]! + 1) continue;
      const pushed = this.dfs(w, sink, Math.min(limit, this.cap[e]!));
      if (pushed > 0) {
        this.cap[e]! -= pushed;
        this.cap[e ^ 1]! += pushed;
        return pushed;
      }
    }
    return 0;
  }
  run(source: number, sink: number) {
    let total = 0;
    while (this.bfs(source, sink)) {
      this.iter = Int32Array.from(this.head);
      for (let f = this.dfs(source, sink, Infinity); f > 0; f = this.dfs(source, sink, Infinity))
        total += f;
    }
    return total;
  }
}

export interface FlowResult {
  /** Most open seats that could be filled if the ignored rules did not exist. */
  value: number;
  open: number;
  /** One such filling, as [seat, person]. */
  filling: [number, number][];
}

/**
 * How many open seats can be filled when some rules are ignored. If the answer is "not all",
 * the full problem is impossible too, so this is a proof.
 *
 * With `block` null, only clashes between two newly placed shifts (rest, days in a row) are
 * ignored; without those two rules the answer is exact. With a number, days in a row are
 * counted in separate blocks of maxRun + 1 days starting at that offset, and weekly limits
 * are ignored.
 */
export function relaxedFill(st: State, block: number | null): FlowResult {
  const q = st.q;
  const { P, D } = q;
  const groupOf = new Map<string, number[]>();
  for (const seat of st.gaps()) {
    const x = q.seats[seat]!;
    const key = `${x.slot}|${x.needsSkill ? 1 : 0}`;
    const g = groupOf.get(key);
    if (g) g.push(seat);
    else groupOf.set(key, [seat]);
  }
  const groups = [...groupOf.values()];
  const open = groups.reduce((a, g) => a + g.length, 0);
  const size = block === null ? 7 : q.maxRun + 1;
  const shift = block === null ? 0 : size - block;
  const spans = Math.ceil((D + shift) / size);
  // Nodes: source, sink, person-blocks, person-days, seat groups. The person node is folded in.
  const [source, sink] = [0, 1];
  const person = 2;
  const span = person + P;
  const day = span + P * spans;
  const group = day + P * D;
  const net = new Network(group + groups.length);
  const groupsOnDay: number[][] = Array.from({ length: D }, () => []);
  groups.forEach((g, i) => {
    net.edge(group + i, sink, g.length);
    groupsOnDay[q.seats[g[0]!]!.day]!.push(i);
  });
  const edges: { edge: number; group: number; person: number }[] = [];
  for (let p = 0; p < P; p++) {
    net.edge(source, person + p, q.totalCap[p]! - st.total[p]!);
    for (let k = 0; k < spans; k++) {
      const from = Math.max(0, k * size - shift);
      const to = Math.min(D, (k + 1) * size - shift);
      let used = 0;
      for (let d = from; d < to; d++) if (st.row[p * D + d]! >= 0) used++;
      const days: { d: number; list: number[] }[] = [];
      for (let d = from; d < to; d++) {
        if (st.row[p * D + d]! >= 0) continue;
        const list = groupsOnDay[d]!.filter((i) => st.canSit(p, groups[i]![0]!));
        if (list.length > 0) days.push({ d, list });
      }
      if (days.length === 0) continue;
      if (block !== null && k * size - shift < 0)
        // Days worked just before the rota fill the part of the first block that lies outside it.
        used += Math.min(q.runBefore[p]!, shift - k * size);
      const cap = block === null ? q.weekCap[p]! - used : q.maxRun - used;
      if (cap <= 0) continue;
      net.edge(person + p, span + p * spans + k, cap);
      for (const { d, list } of days) {
        net.edge(span + p * spans + k, day + p * D + d, 1);
        for (const i of list)
          edges.push({ edge: net.edge(day + p * D + d, group + i, 1), group: i, person: p });
      }
    }
  }
  const value = net.run(source, sink);
  const taken = groups.map(() => 0);
  const filling: [number, number][] = [];
  for (const e of edges)
    if (net.cap[e.edge] === 0) filling.push([groups[e.group]![taken[e.group]!++]!, e.person]);
  return { value, open, filling };
}
