import { describe, expect, it } from 'vitest';
import { ledger, reasonsForGap, unfairness } from '../src/core/fairness';
import { refused, whyRefused } from '../src/core/refusals';
import { plan, shift } from './helpers';

const day = shift('day', '08:00', '16:00');

describe('fair shares, worked by hand', () => {
  it('splits by share percent and leave, and starts from the gap left before', () => {
    const p = plan(['Ann', 'Ben', 'Cy'], [day]);
    p.people[1]!.share = 50;
    // Cy is on leave for all seven days. Ann starts 3 shifts ahead, and nobody is behind.
    p.people[2]!.leave = [{ from: '2026-03-01', to: '2026-03-10' }];
    p.people[0]!.carry.all = 3;
    p.rota = Object.fromEntries(
      [2, 3, 4, 5, 6, 7].map((d) => [`2026-03-0${d}|${d < 5 ? 'ann' : 'ben'}`, 'day']),
    );
    const book = ledger(p);
    // This rota: 6 shifts, split 100 : 50 : 0 = 4, 2, 0. The 3 are levelled 100 : 50 : 100, so
    // Ann starts at 3 - 1.2 = 1.8, Ben at -0.6, Cy at -1.2, and the aims are 2.2, 2.6 and 1.2.
    expect([...book.values()].map((r) => r.all.share)).toEqual([4, 2, 0]);
    expect(book.get('ann')!.all.aim).toBeCloseTo(2.2);
    expect(book.get('ben')!.all.aim).toBeCloseTo(2.6);
    expect(book.get('cy')!.all.aim).toBeCloseTo(1.2);
    expect(book.get('ann')!.all.diff).toBeCloseTo(0.8);
    expect([...book.values()].reduce((a, r) => a + r.all.diff, 0)).toBeCloseTo(0);
    expect([...book.values()].reduce((a, r) => a + r.weekends.now, 0)).toBe(1);
  });

  it('copes with everyone on leave', () => {
    const p = plan(['Ann'], [day]);
    p.people[0]!.leave = [{ from: '2026-03-01', to: '2026-03-10' }];
    expect(ledger(p).get('ann')!.all.share).toBe(0);
    expect(Number.isFinite(unfairness(p))).toBe(true);
  });

  it('adds up the score that the solver lowers', () => {
    const p = plan(['Ann', 'Ben'], [day]);
    p.weights = { all: 1, nights: 0, weekends: 0, holidays: 0, requests: 3 };
    p.rota = { '2026-03-02|ann': 'day', '2026-03-03|ann': 'day' };
    p.people[0]!.requests = [
      { date: '2026-03-02', kind: 'off', shiftId: null },
      { date: '2026-03-03', kind: 'off', shiftId: 'day' },
    ];
    // Shares are 1 and 1, so 1² + 1², plus 3 × 2² for two refusals to one person.
    expect(unfairness(p)).toBeCloseTo(14);
  });

  it('says what holds a person below their share', () => {
    const p = plan(['Ann', 'Ben'], [day]);
    p.people[0]!.offDays = [5, 6];
    p.rota = { '2026-03-07|ben': 'day', '2026-03-08|ben': 'day' };
    expect(reasonsForGap(p, p.people[0]!, 'weekends')).toEqual([
      'never works on the days that have these shifts',
    ]);
    p.people[0]!.carry.all = -5;
    expect(reasonsForGap(p, p.people[0]!, 'all')).toEqual([
      'never works on 2 of the 7 days that have these shifts',
    ]);
  });
});

describe('refused requests', () => {
  const need = [1, 0, 0, 0, 0, 0, 0];
  it('checks every colleague and says why each could not take the shift', () => {
    const p = plan(
      ['Ann', 'Ben', 'Cy', 'Dee'],
      [{ ...day, need }, shift('late', '14:00', '22:00', { need })],
    );
    p.people[0]!.requests = [{ date: '2026-03-02', kind: 'off', shiftId: null }];
    p.people[1]!.leave = [{ from: '2026-03-02', to: '2026-03-02' }];
    p.rota = { '2026-03-02|ann': 'day', '2026-03-02|cy': 'late' };
    const [r, ...others] = refused(p);
    const why = whyRefused(p, r!);
    expect(others).toEqual([]);
    expect(r!.what).toBe('asked to be off on Mon 2 Mar, and works Day');
    expect(why.blocked).toEqual([
      { why: 'on leave', names: ['Ben'] },
      { why: 'already working that day', names: ['Cy'] },
    ]);
    expect(why.possible.map((x) => x.name)).toEqual(['Dee']);
    // Dee has nothing and Ann's request would be met, so the trade can only help.
    expect(why.possible[0]!.change).toBeLessThan(0);
  });

  it('explains a refused request to work', () => {
    const p = plan(['Ann', 'Ben'], [{ ...day, need, skill: 'Key', skilled: 1 }]);
    p.people[1]!.skills = ['Key'];
    p.people[0]!.requests = [{ date: '2026-03-02', kind: 'work', shiftId: 'day' }];
    p.rota = { '2026-03-02|ben': 'day' };
    const [r] = refused(p);
    const why = whyRefused(p, r!);
    expect(r!.what).toBe('asked to work Day on Mon 2 Mar, and is off');
    expect(why.blocked).toEqual([
      { why: 'would leave the shift without the skill it needs', names: ['Ben'] },
    ]);
  });
});
