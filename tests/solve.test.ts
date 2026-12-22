import { describe, expect, it } from 'vitest';
import { ledger, unfairness } from '../src/core/fairness';
import { goalOf } from '../src/core/solve';
import { compile } from '../src/core/problem';
import { findBroken } from '../src/core/rules';
import { samplePlan } from '../src/core/sample';
import { solve } from '../src/core/solve';
import { cellKey, type Plan } from '../src/core/types';

const solved = (p: Plan) => {
  const r = solve(p);
  if (r.status !== 'solved') throw new Error(r.status);
  return { ...p, rota: r.rota };
};

describe('20 people for 8 weeks', () => {
  it('is solved in under 10 seconds with every hard rule kept', () => {
    const start = performance.now();
    const p = solved(samplePlan());
    expect(performance.now() - start).toBeLessThan(10_000);
    expect(findBroken(p)).toEqual([]);
    expect(Object.keys(p.rota)).toHaveLength(416);
  });

  it('gives the same rota for the same seed, and another for another seed', () => {
    const a = solved(samplePlan());
    expect(solved(samplePlan()).rota).toEqual(a.rota);
    expect(solved({ ...samplePlan(), seed: 2 }).rota).not.toEqual(a.rota);
  });

  it('keeps locked cells, both shifts and days off', () => {
    const p = samplePlan();
    p.rota = { [cellKey('2027-03-02', 'p4')]: 'night' };
    p.locked = [cellKey('2027-03-02', 'p4'), cellKey('2027-03-10', 'p1')];
    const q = solved(p);
    expect(q.rota['2027-03-02|p4']).toBe('night');
    expect(q.rota['2027-03-10|p1']).toBeUndefined();
  });

  it('gives fewer nights to people who carried more', () => {
    const p = samplePlan();
    p.people.forEach((q) => (q.carry.nights = 0));
    p.people[3]!.carry.nights = 6;
    const book = ledger(solved(p));
    expect(book.get('p4')!.nights.now).toBeLessThan(book.get('p5')!.nights.now);
  });

  it('leaves no single handover that would lower the score', () => {
    const p = solved(samplePlan());
    const base = unfairness(p);
    for (const key of Object.keys(p.rota).slice(0, 60)) {
      const date = key.slice(0, 10);
      for (const q of p.people) {
        const to = cellKey(date, q.id);
        if (p.rota[to]) continue;
        const rota = Object.fromEntries(Object.entries(p.rota).filter(([k]) => k !== key));
        rota[to] = p.rota[key]!;
        const next = { ...p, rota };
        const change = unfairness(next) - base;
        if (change < -1e-6) expect(findBroken(next)).not.toEqual([]);
      }
    }
  });

  it('uses the same targets in the solver as in the ledger', () => {
    const p = solved(samplePlan());
    const goal = goalOf(p, compile(p));
    [...ledger(p).values()].forEach((row, i) =>
      expect(goal.target[i * 4 + 1]).toBeCloseTo(row.nights.share - row.nights.carry, 9),
    );
  });
});
