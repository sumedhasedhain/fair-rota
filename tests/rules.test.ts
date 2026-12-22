import { describe, expect, it } from 'vitest';
import { findBroken } from '../src/core/rules';
import type { Plan } from '../src/core/types';
import { plan, shift } from './helpers';

const none = [0, 0, 0, 0, 0, 0, 0];
const day = shift('day', '08:00', '16:00', { need: none });
const night = shift('night', '22:00', '06:00', { need: none, night: true });

/** Personal rules only: cover is switched off by the zero needs and filtered out. */
const personal = (p: Plan) => findBroken(p).filter((b) => b.rule !== 'cover');
const rules = (p: Plan) => personal(p).map((b) => b.rule);

describe('validator, known answers', () => {
  it('reports missing, surplus and unskilled cover', () => {
    const p = plan(
      ['Ann', 'Ben'],
      [{ ...day, need: [1, 0, 0, 0, 0, 0, 0], skill: 'Key', skilled: 1 }],
    );
    expect(findBroken(p).map((b) => b.message)).toEqual([
      'Day on Mon 2 Mar has 0 of 1 people',
      'Day on Mon 2 Mar has 0 of 1 with “Key”',
    ]);
    p.rota = { '2026-03-02|ann': 'day', '2026-03-02|ben': 'day' };
    expect(findBroken(p).map((b) => b.rule)).toEqual(['cover', 'skill']);
    p.people[0]!.skills = ['Key'];
    p.rota = { '2026-03-02|ann': 'day' };
    expect(findBroken(p)).toEqual([]);
  });

  it('accepts exactly the minimum rest and rejects one minute less', () => {
    const p = plan(['Ann'], [day, night]);
    p.rota = { '2026-03-02|ann': 'night', '2026-03-03|ann': 'day' };
    p.rules.minRestHours = 2;
    expect(personal(p)).toEqual([]);
    p.shifts = [day, { ...night, end: '06:01' }];
    expect(personal(p)[0]!.message).toBe(
      'Ann: only 1.98 h of rest before Day on Tue 3 Mar, after Night (Mon 2 Mar); the rule is 2 h',
    );
    expect(personal(p)[0]!.cells).toEqual(['2026-03-02|ann', '2026-03-03|ann']);
  });

  it('measures rest in real hours when the clocks change', () => {
    // 20:00 to 07:00 is 11 h on the wall, but 10 h in the night of 27 March 2027.
    const late = shift('late', '12:00', '20:00', { need: none });
    const early = shift('early', '07:00', '12:00', { need: none });
    const p = plan(['Ann'], [late, early], { start: '2027-03-22', timeZone: 'Europe/Berlin' });
    p.rules.minRestHours = 11;
    p.rota = { '2027-03-26|ann': 'late', '2027-03-27|ann': 'early' };
    expect(personal(p)).toEqual([]);
    p.rota = { '2027-03-27|ann': 'late', '2027-03-28|ann': 'early' };
    expect(personal(p)[0]!.message).toContain('only 10 h of rest');
  });

  it('stops a night shift from running into leave or an unavailable day', () => {
    const p = plan(['Ann'], [day, night]);
    p.people[0]!.leave = [{ from: '2026-03-04', to: '2026-03-05' }];
    p.rota = { '2026-03-03|ann': 'night' };
    expect(rules(p)).toEqual(['leave']);
    p.rota = { '2026-03-03|ann': 'day' };
    expect(rules(p)).toEqual([]);
    p.people[0]!.leave = [];
    p.people[0]!.offDays = [2];
    p.rota = { '2026-03-03|ann': 'night' };
    expect(rules(p)).toEqual(['offDay']);
    // A shift that ends at midnight sharp does not reach the next day.
    p.shifts = [{ ...night, start: '16:00', end: '00:00' }];
    expect(rules(p)).toEqual([]);
  });

  it('also stops a night shift on the last day from running into leave after the rota', () => {
    const p = plan(['Ann'], [night]);
    p.people[0]!.leave = [{ from: '2026-03-09', to: '2026-03-20' }];
    p.rota = { '2026-03-08|ann': 'night' };
    expect(rules(p)).toEqual(['leave']);
  });

  it('counts days in a row and rest across the start of the rota', () => {
    const p = plan(['Ann'], [day, night]);
    p.rules = { minRestHours: 11, maxConsecutiveDays: 3 };
    p.history = ['2026-02-27', '2026-02-28', '2026-03-01'].map((date) => ({
      personId: 'ann',
      date,
      start: '08:00',
      end: '16:00',
    }));
    expect(rules(p)).toEqual([]);
    p.rota = { '2026-03-02|ann': 'day' };
    expect(personal(p)[0]!.message).toBe(
      'Ann: works 4 days in a row, Fri 27 Feb to Mon 2 Mar; the limit is 3',
    );
    p.history = [{ personId: 'ann', date: '2026-03-01', start: '22:00', end: '06:00' }];
    expect(rules(p)).toEqual(['rest']);
  });

  it('checks weekly and overall limits, counting weeks from the first day of the rota', () => {
    const p = plan(['Ann'], [day], { start: '2026-03-04', weeks: 2 });
    p.people[0]!.maxPerWeek = 2;
    // Tue 10 March closes the first seven days, Wed 11 March opens the next.
    p.rota = Object.fromEntries(
      ['2026-03-05', '2026-03-10', '2026-03-11', '2026-03-13'].map((d) => [`${d}|ann`, 'day']),
    );
    expect(rules(p)).toEqual([]);
    p.rota['2026-03-07|ann'] = 'day';
    expect(rules(p)).toEqual(['weekCap']);
    p.people[0]!.maxPerWeek = null;
    p.people[0]!.maxTotal = 4;
    expect(rules(p)).toEqual(['totalCap']);
  });
});
