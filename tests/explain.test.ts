import { describe, expect, it } from 'vitest';
import { explain } from '../src/core/explain';
import { solve } from '../src/core/solve';
import { plan, shift } from './helpers';
import { samplePlan } from '../src/core/sample';
import { findBroken } from '../src/core/rules';

const only = (n: number, i: number) => Array.from({ length: 7 }, (_, d) => (d === i ? n : 0));

describe('explanations, known answers', () => {
  it('names the leave and the weekday that empty one shift, and nothing else', () => {
    const p = plan(['Ann', 'Ben', 'Cy'], [shift('day', '08:00', '16:00', { need: only(2, 3) })]);
    p.people[0]!.leave = [{ from: '2026-03-04', to: '2026-03-06' }];
    p.people[1]!.offDays = [3];
    p.people[2]!.maxPerWeek = 3; // true, but beside the point
    const r = solve(p);
    if (r.status !== 'impossible') throw new Error(r.status);
    expect(r.conflict.headline).toBe(
      '2 places on Thu 5 Mar cannot all be filled without breaking a rule.',
    );
    expect(r.conflict.reasons.map((x) => x.text)).toEqual([
      'Day on Thu 5 Mar needs 2 people',
      'Ann is on leave, Wed 4 Mar to Fri 6 Mar',
      'Ben never works on Thu',
    ]);
    expect(r.conflict.notes[0]).toBe('Under these rules at most 1 of the 2 places can be filled.');
    expect(r.conflict.minimal).toBe(true);
    expect(r.gaps).toBe(1);
  });

  it('blames rest when a night runs into the next morning', () => {
    const p = plan(
      ['Ann'],
      [
        shift('early', '07:00', '15:00', { need: only(1, 1) }),
        shift('night', '22:00', '06:00', { need: only(1, 0) }),
      ],
    );
    const c = explain(p)!;
    expect(c.reasons.map((x) => x.id)).toEqual(['rest', 'cover|0|1', 'cover|1|0']);
  });

  it('blames days in a row, with the previous rota when that is needed', () => {
    const p = plan(['Ann'], [shift('day', '08:00', '16:00', { need: only(1, 0) })]);
    p.rules.maxConsecutiveDays = 1;
    p.history = [{ personId: 'ann', date: '2026-03-01', start: '08:00', end: '16:00' }];
    expect(explain(p)!.reasons.map((x) => x.id)).toEqual(['run', 'history', 'cover|0|0']);
    p.history = [];
    expect(explain(p)).toBeNull();
    expect(solve(p).status).toBe('solved');
  });

  it('names a missing skill', () => {
    const p = plan(
      ['Ann', 'Ben'],
      [shift('day', '08:00', '16:00', { need: only(1, 0), skill: 'First aid', skilled: 1 })],
    );
    const c = explain(p)!;
    expect(c.reasons.map((x) => x.text)).toEqual(['Day on Mon 2 Mar needs 1 with “First aid”']);
    expect(c.notes).toContain('Nobody has the skill “First aid”.');
  });

  it('names locked cells that clash with leave, and keeps them visible in the partial rota', () => {
    const p = plan(['Ann', 'Ben'], [shift('day', '08:00', '16:00', { need: only(1, 0) })]);
    p.rota = { '2026-03-02|ann': 'day' };
    p.locked = ['2026-03-02|ann'];
    p.people[0]!.leave = [{ from: '2026-03-02', to: '2026-03-02' }];
    const r = solve(p);
    if (r.status !== 'impossible') throw new Error(r.status);
    expect(r.conflict.headline).toBe('The locked cells break the rules on their own.');
    expect(r.conflict.reasons.map((x) => x.kind)).toEqual(['person', 'lock']);
    expect(findBroken({ ...p, rota: r.partial }).map((b) => b.rule)).toEqual(['leave']);
  });

  it('names a lock on a shift that does not run that day', () => {
    const p = plan(['Ann'], [shift('day', '08:00', '16:00', { need: only(1, 0) })]);
    p.rota = { '2026-03-04|ann': 'day' };
    p.locked = ['2026-03-04|ann'];
    const c = explain(p)!;
    expect(c.headline).toBe('Someone is locked to a shift that does not run on Wed 4 Mar.');
    expect(c.reasons.map((x) => x.text)).toEqual([
      'Day on Wed 4 Mar needs nobody',
      'Ann is locked to Day on Wed 4 Mar',
    ]);
  });

  it('gives the totals when the limits add up to too little', () => {
    const p = samplePlan();
    p.people.forEach((q) => (q.maxPerWeek = 2));
    const r = solve(p);
    if (r.status !== 'impossible') throw new Error(r.status);
    const said = /at most (\d+) of the (\d+) places/.exec(r.conflict.notes[0]!)!;
    expect(Number(said[2])).toBe(Number(said[1]) + 1);
    const people = r.conflict.reasons.filter((x) => x.kind === 'person').length;
    expect(people).toBeGreaterThan(15);
    // The partial rota has gaps in cover and breaks nothing else.
    const broken = new Set(findBroken({ ...p, rota: r.partial }).map((b) => b.rule));
    expect([...broken].every((rule) => rule === 'cover' || rule === 'skill')).toBe(true);
  });

  it('says it does not know, instead of guessing, when the budget runs out', () => {
    const p = samplePlan();
    p.rules.minRestHours = 48;
    const r = solve(p);
    expect(r.status).toBe('unknown');
    if (r.status === 'unknown') expect(r.gaps).toBeGreaterThan(0);
  }, 30_000);
});
