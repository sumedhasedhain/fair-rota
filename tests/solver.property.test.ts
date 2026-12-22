import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { unfairness } from '../src/core/fairness';
import { ruleIds } from '../src/core/problem';
import { findBroken } from '../src/core/rules';
import { solve } from '../src/core/solve';
import { bruteForce, smallPlan } from './helpers';

const counted = { solved: 0, impossible: 0, best: 0 };

describe('solver against brute force on small random plans', () => {
  it('finds a rota exactly when one exists, and explains the rest correctly', async () => {
    await fc.assert(
      fc.property(smallPlan, (p) => {
        const result = solve(p);
        const exists = bruteForce(p, () => true);
        expect(result.status).toBe(exists ? 'solved' : 'impossible');
        if (result.status === 'solved') {
          counted.solved++;
          expect(findBroken({ ...p, rota: result.rota })).toEqual([]);
          for (const key of p.locked) expect(result.rota[key]).toBe(p.rota[key]);
          let best = Infinity;
          bruteForce(p, (rota) => {
            best = Math.min(best, unfairness({ ...p, rota }));
            return false;
          });
          const got = unfairness({ ...p, rota: result.rota });
          expect(got).toBeGreaterThanOrEqual(best - 1e-6);
          if (got < best + 1e-6) counted.best++;
        } else if (result.status === 'impossible') {
          counted.impossible++;
          const core = result.conflict.reasons.map((r) => r.id);
          const known = ruleIds(p);
          expect(core.every((id) => known.includes(id))).toBe(true);
          expect(result.conflict.minimal).toBe(true);
          // The named rules alone are impossible, and dropping any one of them is enough.
          expect(
            bruteForce(
              p,
              () => true,
              (id) => core.includes(id),
            ),
          ).toBe(false);
          for (const out of core)
            expect(
              bruteForce(
                p,
                () => true,
                (id) => id !== out && core.includes(id),
              ),
            ).toBe(true);
          // The partial rota may have gaps. It breaks a rule about a person only where the
          // locked cells do so by themselves.
          for (const b of findBroken({ ...p, rota: result.partial }))
            if (b.rule !== 'cover' && b.rule !== 'skill')
              expect(b.cells.every((c) => p.locked.includes(c))).toBe(true);
        }
      }),
      { numRuns: Number(process.env.RUNS ?? 400), seed: Number(process.env.SEED ?? 20260302) },
    );
    process.stderr.write(JSON.stringify(counted) + '\n');
    expect(counted.solved).toBeGreaterThan(40);
    expect(counted.impossible).toBeGreaterThan(40);
    // Local search is not a proof of the best score, but on plans this small it should reach it.
    expect(counted.best / counted.solved).toBeGreaterThan(0.95);
  }, 600_000);
});
