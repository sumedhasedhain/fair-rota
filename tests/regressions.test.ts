/** One test for each defect found by review. Each failed before its fix. */
import { describe, expect, it } from 'vitest';
import { readPrevious, toCsv, withPrevious } from '../src/core/csv';
import { explain, minimise } from '../src/core/explain';
import { ledger, unfairness } from '../src/core/fairness';
import { fold, toIcs } from '../src/core/ics';
import { compile, State } from '../src/core/problem';
import { refused, whyRefused } from '../src/core/refusals';
import { findBroken, planDates } from '../src/core/rules';
import { newPerson, samplePlan } from '../src/core/sample';
import { solve } from '../src/core/solve';
import { addDays, shiftSpan } from '../src/core/time';
import { cellKey, type Plan } from '../src/core/types';
import { plan, shift } from './helpers';

const only = (n: number, ...days: number[]) =>
  Array.from({ length: 7 }, (_, d) => (days.includes(d) ? n : 0));
const built = (p: Plan): Plan => {
  const r = solve(p);
  if (r.status !== 'solved') throw new Error(r.status);
  return { ...p, rota: r.rota };
};
const day = shift('day', '08:00', '16:00', { need: only(1, 0) });
const night = shift('night', '22:00', '06:00', { need: only(1, 0), night: true });

describe('refused requests', () => {
  it('offers the same-day swap for a "no Night" request', () => {
    const p = plan(['Ann', 'Ben'], [day, night]);
    p.people[0]!.requests = [{ date: p.start, kind: 'off', shiftId: 'night' }];
    p.rota = { [`${p.start}|ann`]: 'night', [`${p.start}|ben`]: 'day' };
    const why = whyRefused(p, refused(p)[0]!);
    expect(why.blocked).toEqual([]);
    expect(why.possible.map((x) => x.name)).toEqual(['Ben']);
    expect(why.possible[0]!.change).toBeCloseTo(2 - unfairness(p));
  });

  it('agrees with trying every exchange of two cells, for every kind of request', () => {
    let trades = 0;
    let stopped = 0;
    for (let seed = 1; seed <= 4; seed++) {
      const p = built({ ...samplePlan(), seed });
      const dates = planDates(p);
      p.people.forEach((q, i) => {
        q.requests = dates
          .filter((_, d) => (d + i) % 23 === seed)
          .map((date, n) => ({
            date,
            kind: n % 2 ? 'off' : 'work',
            shiftId: [null, 'early', 'late', 'night'][(n + i) % 4]!,
          }));
      });
      // Some rotas are broken by hand, because reasons are read then too.
      if (seed > 2)
        dates.slice(0, 14 * seed).forEach((d) => Reflect.deleteProperty(p.rota, cellKey(d, 'p5')));
      const amount = (x: Plan) => findBroken(x).length;
      for (const item of refused(p)) {
        const { person, request } = item;
        const why = whyRefused(p, item);
        const mine = cellKey(request.date, person.id);
        const named = [...why.blocked.flatMap((b) => b.names), ...why.possible.map((x) => x.name)];
        expect(new Set(named).size).toBe(named.length);
        for (const q of p.people) {
          if (q === person) continue;
          const theirs = cellKey(request.date, q.id);
          const rota = { ...p.rota };
          const [a, b] = [rota[mine], rota[theirs]];
          for (const [key, value] of [
            [mine, b],
            [theirs, a],
          ] as const)
            if (value === undefined) Reflect.deleteProperty(rota, key);
            else rota[key] = value;
          const next = { ...p, rota };
          const met = !refused(next).some((r) => r.person === person && r.request === request);
          const can = why.possible.some((x) => x.name === q.name);
          if (!met) expect(can).toBe(false);
          else if (seed <= 2) expect(can).toBe(amount(next) === 0);
          else if (amount(next) > amount(p)) expect(can).toBe(false);
          if (can) trades++;
          else if (met) stopped++;
        }
      }
    }
    expect(trades).toBeGreaterThan(50);
    expect(stopped).toBeGreaterThan(50);
  });

  it('does not blame a rule that was broken before and gets better', () => {
    const p = plan(['Ann', 'Ben'], [{ ...day, need: [1, 1, 1, 1, 0, 0, 0] }]);
    p.rules.maxConsecutiveDays = 2;
    p.rota = Object.fromEntries([0, 1, 2, 3].map((d) => [`${addDays(p.start, d)}|ann`, 'day']));
    p.people[0]!.requests = [{ date: addDays(p.start, 3), kind: 'off', shiftId: null }];
    const why = whyRefused(p, refused(p)[0]!);
    expect(why.possible.map((x) => x.name)).toEqual(['Ben']);
  });

  it('says when no trade is needed at all', () => {
    const p = plan(['Ann', 'Ben'], [day]);
    p.people[0]!.requests = [{ date: p.start, kind: 'work', shiftId: 'day' }];
    const why = whyRefused(p, refused(p)[0]!);
    expect(why.possible.map((x) => x.name)).toEqual(['Ann']);
  });
});

describe('carrying on into the next rota', () => {
  const four = (names = ['Ann', 'Ben', 'Cy', 'Dee']) =>
    plan(names, [shift('day', '08:00', '16:00', { need: [2, 2, 2, 2, 2, 2, 2] })], { weeks: 4 });
  const next = (p: Plan, names?: string[]) => {
    const q = { ...four(names), start: addDays(p.start, 28) };
    return built(withPrevious(q, readPrevious(q, toCsv(p))));
  };
  const shifts = (p: Plan) => [...ledger(p).values()].map((r) => r.all.now);

  it('does not take leave back in the rota after it', () => {
    const p = four();
    p.people[0]!.leave = [{ from: p.start, to: addDays(p.start, 13) }];
    const first = built(p);
    expect(shifts(first)).toEqual([8, 16, 16, 16]);
    expect(shifts(next(first))).toEqual([14, 14, 14, 14]);
  });

  it('does not make a new person catch up on the past', () => {
    const second = next(built(four()), ['Ann', 'Ben', 'Cy', 'Dee', 'Eve']);
    const eve = shifts(second)[4]!;
    expect(eve).toBeGreaterThanOrEqual(11);
    expect(eve).toBeLessThanOrEqual(12);
  });

  it('does make up for a gap that was left open', () => {
    const p = built(four());
    const [from] = Object.keys(p.rota).filter((k) => k.endsWith('ann'));
    const free = p.people.find((q) => !p.rota[cellKey(from!.slice(0, 10), q.id)])!;
    p.rota[cellKey(from!.slice(0, 10), free.id)] = 'day';
    Reflect.deleteProperty(p.rota, from!);
    const second = shifts(next(p));
    expect(second[0]).toBe(15);
    expect(second[p.people.indexOf(free)]).toBe(13);
  });

  it('shares out what a person who left leaves behind', () => {
    const p = built(four());
    const second = next(p, ['Ben', 'Cy', 'Dee', 'Eve']);
    const sum = second.people.reduce((a, q) => a + q.carry.all, 0);
    expect(sum).toBeCloseTo(0, 1);
    expect(second.people[3]!.carry.all).toBe(0);
  });

  it('keeps the gap of someone who had no shift at all', () => {
    const p = four();
    p.people[0]!.leave = [{ from: p.start, to: addDays(p.start, 27) }];
    p.people[0]!.carry.nights = -3;
    const q = { ...four(), start: addDays(p.start, 28) };
    const read = readPrevious(q, toCsv(built(p)));
    expect(read.carry.get('ann')!.nights).toBeCloseTo(-2.25);
  });
});

describe('explanations', () => {
  it('names an overlap between two shifts, and the rest rule behind it', () => {
    const p = plan(
      ['Ann'],
      [
        shift('early', '07:00', '15:00', { need: only(1, 1) }),
        shift('night', '22:00', '07:30', { need: only(1, 0) }),
      ],
    );
    const { notes } = explain(p)!;
    expect(notes).toContain(
      'Night on Mon 2 Mar ends at 07:30 on Tue 3 Mar, after Early on Tue 3 Mar has started at 07:00, so nobody can work both. The rule of 11 h of rest forbids it as well.',
    );
    expect(notes).toContain(
      'There is 1 person in the plan, and each works at most one shift a day.',
    );
  });

  it('gives the rest there would be when the rest rule is part of the clash', () => {
    const p = plan(
      ['Ann'],
      [
        shift('early', '07:00', '15:00', { need: only(1, 1) }),
        shift('late', '14:00', '22:00', { need: only(1, 0) }),
      ],
    );
    expect(explain(p)!.notes).toContain(
      'Between Late on Mon 2 Mar and Early on Tue 3 Mar there are only 9 h of rest.',
    );
  });

  it('does not call a set minimal when one of its tests had no answer', () => {
    const test = (active: ReadonlySet<string>) =>
      active.size === 2 ? 'impossible' : active.has('a') ? 'unknown' : 'possible';
    expect(minimise(['a', 'b'], test)).toEqual({ ids: ['a', 'b'], minimal: false });
  });
});

describe('time and files', () => {
  it('never ends a shift before it starts, even inside the skipped hour', () => {
    const minutes = (start: string, end: string) => {
      const s = shiftSpan('2027-03-14', { start, end }, 'America/New_York');
      return s.end - s.start;
    };
    expect(minutes('02:15', '03:00')).toBe(45);
    expect(minutes('02:00', '03:00')).toBe(60);
    expect(minutes('01:30', '02:30')).toBe(60);
  });

  it('makes no calendar for a person without shifts', () => {
    const p = plan(['Ann', 'Ben'], [day]);
    p.rota = { [`${p.start}|ann`]: 'day' };
    expect(toIcs(p, 'ben', 0)).toBeNull();
    expect(toIcs(p, 'ann', 0)).toContain('BEGIN:VEVENT');
  });

  it('fills folded lines to exactly 75 octets, the leading space included', () => {
    const lines = fold('x'.repeat(75 + 74 + 74)).split('\r\n');
    expect(lines.map((l) => l.length)).toEqual([75, 75, 75]);
  });

  it('keeps names that already start with an apostrophe and a formula sign', () => {
    const p = plan(["'=q", "'Ann", '=z', "''+b"], [{ ...day, need: only(4, 0) }]);
    p.people.forEach((q, i) => (q.id = `p${i}`));
    const q = { ...p, start: addDays(p.start, 7) };
    expect(readPrevious(q, toCsv(built(p))).unknown).toEqual([]);
  });

  it('notices a file that was cut off between two lines', () => {
    const p = built(samplePlan());
    const cut = toCsv(p).split('\r\n').slice(0, 200).join('\r\n');
    const q = { ...samplePlan(), start: addDays(p.start, 56) };
    expect(() => readPrevious(q, cut)).toThrow(/cut off/);
  });

  it('reports the dates it read and who was not in the file', () => {
    const p = built(plan(['Ann'], [{ ...day, need: only(1, 0, 3) }]));
    const q = { ...p, start: '2032-03-01', people: [...p.people, newPerson('eve', 'Eve')] };
    expect(readPrevious(q, toCsv(p))).toMatchObject({
      from: '2026-03-02',
      to: '2026-03-05',
      missing: ['Eve'],
    });
  });
});

describe('solver rules at the boundary', () => {
  it.each([
    ['06:00', true],
    ['05:59', false],
  ])('rest of 11 h before %s is allowed: %s', (start, ok) => {
    const p = plan(['Ann'], [shift('early', start, '14:00'), shift('late', '11:00', '19:00')]);
    const st = new State(compile(p));
    const late = st.q.seats.findIndex((x) => x.day === 0 && x.shift === 1);
    st.place(late, 0);
    expect(st.fits(0, 1, 0)).toBe(ok);
    p.history = [{ personId: 'ann', date: addDays(p.start, -1), start: '11:00', end: '19:00' }];
    expect(new State(compile(p)).fits(0, 0, 0)).toBe(ok);
  });
});

describe('hours', () => {
  it('counts hours beside the shifts and says how far they are from an even split', () => {
    const p = plan(
      ['Ann', 'Ben'],
      [
        shift('short', '09:00', '13:00', { need: only(1, 0) }),
        shift('long', '08:00', '20:00', { need: only(1, 0) }),
      ],
    );
    p.rota = { [`${p.start}|ann`]: 'short', [`${p.start}|ben`]: 'long' };
    const book = ledger(p);
    expect(book.get('ann')!.all.diff).toBe(0);
    expect(book.get('ann')!.hours).toEqual({ now: 4, share: 8, diff: -4 });
    expect(book.get('ben')!.hours).toEqual({ now: 12, share: 8, diff: 4 });
  });
});
