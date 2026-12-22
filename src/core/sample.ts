import { addDays } from './time';
import { zero } from './fairness';
import type { Person, Plan, Shift } from './types';

export const DEFAULT_WEIGHTS = { all: 2, nights: 4, weekends: 4, holidays: 4, requests: 3 };

export const newPerson = (id: string, name: string, more: Partial<Person> = {}): Person => ({
  id,
  name,
  skills: [],
  share: 100,
  offDays: [],
  maxPerWeek: null,
  maxTotal: null,
  leave: [],
  requests: [],
  carry: zero(),
  ...more,
});

export function emptyPlan(id: string, start: string, timeZone: string): Plan {
  return {
    version: 1,
    id,
    title: 'New rota',
    sample: false,
    start,
    weeks: 4,
    timeZone,
    holidays: [],
    shifts: [],
    people: [],
    rules: { minRestHours: 11, maxConsecutiveDays: 5 },
    weights: { ...DEFAULT_WEIGHTS },
    history: [],
    seed: 1,
    rota: {},
    locked: [],
  };
}

/** Invented clinic: 20 people, 8 weeks, across the European clock change of 28 March 2027. */
export function samplePlan(): Plan {
  const start = '2027-03-01';
  const day = (n: number) => addDays(start, n);
  const shifts: Shift[] = [
    {
      id: 'early',
      name: 'Early',
      code: 'E',
      start: '07:00',
      end: '15:00',
      night: false,
      need: [3, 3, 3, 3, 3, 2, 2],
      skill: 'Lead',
      skilled: 1,
    },
    {
      id: 'late',
      name: 'Late',
      code: 'L',
      start: '14:30',
      end: '22:30',
      night: false,
      need: [3, 3, 3, 3, 3, 2, 2],
      skill: null,
      skilled: 0,
    },
    {
      id: 'night',
      name: 'Night',
      code: 'N',
      start: '22:00',
      end: '07:30',
      night: true,
      need: [2, 2, 2, 2, 2, 2, 2],
      skill: 'Lead',
      skilled: 1,
    },
  ];
  const names = [
    'Amara',
    'Bilal',
    'Chiara',
    'Dawit',
    'Elif',
    'Farah',
    'Goran',
    'Hana',
    'Idris',
    'Jonas',
    'Kavya',
    'Lucía',
    'Mateo',
    'Noor',
    'Oskar',
    'Priya',
    'Quinn',
    'Rosa',
    'Samir',
    'Tove',
  ];
  const people = names.map((name, i) =>
    newPerson(`p${i + 1}`, name, {
      skills: i % 5 < 2 ? ['Lead'] : [],
      maxPerWeek: 5,
      carry: {
        all: 0,
        nights: [2, 0, 1, 3, 0][i % 5]!,
        weekends: [1, 2, 0, 1, 1, 3, 0][i % 7]!,
        holidays: i % 4 === 0 ? 1 : 0,
      },
    }),
  );
  const edit = (i: number, more: Partial<Person>) => Object.assign(people[i]!, more);
  edit(2, { leave: [{ from: day(7), to: day(20) }] });
  edit(5, {
    leave: [{ from: day(28), to: day(34) }],
    requests: [{ date: day(12), kind: 'off', shiftId: null }],
  });
  edit(7, { share: 60, maxPerWeek: 3 });
  edit(9, { offDays: [5, 6] });
  edit(11, { leave: [{ from: day(42), to: day(55) }] });
  edit(13, { share: 50, maxPerWeek: 3, offDays: [2] });
  // Six people ask for Easter Sunday off, and two leads ask for the same weekend.
  for (const i of [0, 3, 8, 12, 15, 17])
    people[i]!.requests.push({ date: day(27), kind: 'off', shiftId: null });
  for (const i of [1, 5, 6, 10, 11, 16])
    people[i]!.requests.push({ date: day(27), kind: 'off', shiftId: null });
  for (const i of [4, 14, 18, 19])
    people[i]!.requests.push({ date: day(27), kind: 'off', shiftId: null });
  edit(16, {
    requests: [...people[16]!.requests, { date: day(16), kind: 'work', shiftId: 'late' }],
  });
  edit(18, {
    requests: [...people[18]!.requests, { date: day(33), kind: 'off', shiftId: 'night' }],
  });
  return {
    ...emptyPlan('sample-clinic', start, 'Europe/Berlin'),
    title: 'Riverside clinic',
    sample: true,
    weeks: 8,
    holidays: ['2027-03-26', '2027-03-28', '2027-03-29'],
    shifts,
    people,
  };
}
