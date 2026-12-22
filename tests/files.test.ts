import { describe, expect, it } from 'vitest';
import { parseCsv, readPrevious, toCsv, withPrevious } from '../src/core/csv';
import { ledger } from '../src/core/fairness';
import { fold, toIcs } from '../src/core/ics';
import { InputError, parsePlan, parsePlanFile } from '../src/core/parse';
import { samplePlan } from '../src/core/sample';
import { solve } from '../src/core/solve';
import { addDays } from '../src/core/time';
import { CATEGORIES, type Plan } from '../src/core/types';
import { plan, shift } from './helpers';

const day = shift('day', '08:00', '16:00');
const night = shift('night', '22:00', '06:00', { night: true });
const NOW = Date.UTC(2026, 0, 2, 3, 4, 5);

describe('calendar file', () => {
  it('writes the right instants across a clock change and a month end', () => {
    const p = plan(['Ann'], [night], { start: '2027-03-22', weeks: 2, timeZone: 'Europe/Berlin' });
    p.rota = { '2027-03-27|ann': 'night', '2027-03-31|ann': 'night' };
    const lines = toIcs(p, null, NOW)!.split('\r\n');
    expect(lines.filter((l) => /^DT(START|END|STAMP)/.test(l))).toEqual([
      'DTSTAMP:20260102T030405Z',
      'DTSTART:20270327T210000Z', // 22:00 at +01:00
      'DTEND:20270328T040000Z', // 06:00 at +02:00, so 7 hours
      'DTSTAMP:20260102T030405Z',
      'DTSTART:20270331T200000Z',
      'DTEND:20270401T040000Z',
    ]);
    expect(lines.slice(0, 3)).toEqual([
      'BEGIN:VCALENDAR',
      'VERSION:2.0',
      'PRODID:-//fair-rota//fair-rota 0.1//EN',
    ]);
    expect(new Set(lines.filter((l) => l.startsWith('UID:'))).size).toBe(2);
    expect(toIcs(p, null, NOW)!.endsWith('END:VCALENDAR\r\n')).toBe(true);
  });
  it('escapes text, and exports one person alone', () => {
    const p = plan(['Ann', 'Ben'], [{ ...day, name: 'Day; A, B\\C' }]);
    p.rota = { '2026-03-02|ann': 'day', '2026-03-03|ben': 'day' };
    const ics = toIcs(p, 'ben', NOW)!;
    expect(ics.match(/BEGIN:VEVENT/g)).toHaveLength(1);
    expect(ics).toContain('SUMMARY:Day\\; A\\, B\\\\C (New rota)');
  });
  it('folds at 75 octets without cutting a character', () => {
    const line = `SUMMARY:${'é😀'.repeat(40)}`;
    const parts = fold(line).split('\r\n');
    for (const part of parts) expect(new TextEncoder().encode(part).length).toBeLessThanOrEqual(75);
    expect(parts.map((x, i) => (i ? x.slice(1) : x)).join('')).toBe(line);
  });
});

describe('CSV', () => {
  it('defuses formulas and quotes, and reads its own output back', () => {
    const p = plan(['=cmd()', 'O"Neil, Sam', 'Zoë'], [night], { holidays: ['2026-03-03'] });
    p.people.forEach((q, i) => (q.id = `p${i}`));
    p.rota = { '2026-03-02|p0': 'night', '2026-03-03|p1': 'night', '2026-03-08|p2': 'night' };
    const csv = toCsv(p);
    expect(csv.split('\r\n').slice(0, 4)).toEqual([
      '\ufeffDate,Weekday,Shift,Start,End,Person,Night,Weekend,Holiday,Hours,Shifts of this person,Gap in shifts,Gap in nights,Gap in weekends,Gap in holidays',
      '2026-03-02,Mon,Night,22:00,06:00,"\'=cmd()",yes,no,no,8,1,0,0,-0.33,-0.33',
      '2026-03-03,Tue,Night,22:00,06:00,"O""Neil, Sam",yes,no,yes,8,1,0,0,-0.33,0.67',
      '2026-03-08,Sun,Night,22:00,06:00,Zoë,yes,yes,no,8,1,0,0,0.67,-0.33',
    ]);
    const next: Plan = { ...p, start: '2026-03-09', rota: {} };
    const read = readPrevious(next, csv);
    expect(read.unknown).toEqual([]);
    expect(read.carry.get('p0')).toEqual({ all: 0, nights: 0, weekends: -0.33, holidays: -0.33 });
    expect(read.carry.get('p1')).toEqual({ all: 0, nights: 0, weekends: -0.33, holidays: 0.67 });
    expect(read.carry.get('p2')).toEqual({ all: 0, nights: 0, weekends: 0.67, holidays: -0.33 });
    expect(read.history).toHaveLength(3);
  });

  it('carries a full rota into the next one, load and rest included', () => {
    const p = samplePlan();
    const r = solve(p);
    if (r.status !== 'solved') throw new Error(r.status);
    p.rota = r.rota;
    const next = { ...samplePlan(), start: addDays(p.start, 56) };
    const joined = parsePlan(withPrevious(next, readPrevious(next, toCsv(p))));
    for (const [id, row] of ledger(p)) {
      const carry = joined.people.find((q) => q.id === id)!.carry;
      for (const c of CATEGORIES) expect(Math.abs(carry[c] - row[c].diff)).toBeLessThan(0.02);
    }
    expect(solve(joined).status).toBe('solved');
  });

  it('compares with an even split when a file has no gap columns', () => {
    const p = plan(['Ann', 'Ben'], [day], { start: '2026-04-01' });
    const read = readPrevious(
      p,
      'Date,Start,End,Person\n2026-03-01,08:00,16:00,Ann\n2026-03-02,08:00,16:00,Ann\n2026-03-03,08:00,16:00,Ben',
    );
    expect(read.estimated).toBe(true);
    expect([read.carry.get('ann')!.all, read.carry.get('ben')!.all]).toEqual([0.5, -0.5]);
  });

  it('says what is wrong with a file', () => {
    const p = plan(['Ann'], [day], { start: '2026-04-01' });
    const head = 'Date,Start,End,Person,Night\n';
    const read = (body: string) => () => readPrevious(p, body);
    expect(read('a,b\n1,2')).toThrow('no “date” column');
    expect(read('')).toThrow('no “date” column');
    expect(read(head)).toThrow('no shifts');
    expect(read(`${head}2026-02-30,08:00,16:00,Ann,no`)).toThrow(
      'Row 2: “2026-02-30” is not a date',
    );
    expect(read(`${head}2026-03-01,8,16:00,Ann,no`)).toThrow('Row 2: start and end');
    expect(read(`${head}2026-03-01,08:00,16:00,Ann,maybe`)).toThrow('must be yes or no');
    expect(read(`${head}2026-04-01,08:00,16:00,Ann,no`)).toThrow('this rota starts on 2026-04-01');
    expect(read(`${head}2026-03-01,08:00,16:00,Bob,no`)).toThrow('No name in the CSV');
    expect(read(`${head}2026-03-01,08:00,16:00,Ann,no\n2026-03-01,16:00,20:00,ann,no`)).toThrow(
      'already has a shift',
    );
    expect(() => parseCsv('a,"b')).toThrow(InputError);
    const some = readPrevious(
      p,
      `${head}2026-03-01,08:00,16:00,ANN,no\n2026-03-01,08:00,16:00,Bob,no`,
    );
    expect(some.unknown).toEqual(['Bob']);
    expect(some.shifts).toBe(1);
  });
});

describe('plan files', () => {
  it('reads back what was saved', () => {
    const p = samplePlan();
    p.rota = { '2027-03-01|p1': 'early' };
    p.locked = ['2027-03-01|p1'];
    expect(parsePlanFile(JSON.stringify(p))).toEqual(p);
  });
  it('drops cells outside the plan', () => {
    const p = samplePlan();
    p.rota = { '2020-01-01|p1': 'early', '2027-03-01|nobody': 'early', '2027-03-01|p1': 'gone' };
    p.locked = ['2020-01-01|p1'];
    expect(parsePlan(p)).toMatchObject({ rota: {}, locked: [] });
  });
  const bad: [string, (p: Record<string, unknown> & Plan) => void, string][] = [
    ['version', (p) => Object.assign(p, { version: 9 }), 'newer version'],
    ['weeks', (p) => (p.weeks = 500), 'from 1 to 12'],
    ['zone', (p) => (p.timeZone = 'Moon/Base'), 'time zone is not known'],
    ['start', (p) => (p.start = '2027-02-31'), 'must be a real date'],
    [
      'leave',
      (p) => (p.people[0]!.leave = [{ from: '2027-03-05', to: '2027-03-01' }]),
      'ends before',
    ],
    ['names', (p) => (p.people[1]!.name = 'AMARA'), 'used twice'],
    ['empty name', (p) => (p.people[1]!.name = '  '), 'cannot be empty'],
    ['hidden text', (p) => (p.people[1]!.name = 'a\u202eb'), 'control character'],
    ['codes', (p) => (p.shifts[1]!.code = 'e'), 'used twice'],
    ['skill count', (p) => (p.shifts[0]!.skilled = 9), 'cannot fit'],
    [
      'request',
      (p) => (p.people[0]!.requests = [{ date: '2027-03-01', kind: 'off', shiftId: 'x' }]),
      'unknown shift',
    ],
    ['too many', (p) => (p.people = Array.from({ length: 61 }, () => p.people[0]!)), 'at most 60'],
    ['prototype id', (p) => (p.people[0]!.id = '__proto__'), 'not a valid id'],
    ['number as text', (p) => Object.assign(p.rules, { minRestHours: '11' }), 'must be a number'],
  ];
  it.each(bad)('rejects a bad %s with a clear message', (_, spoil, message) => {
    const p = samplePlan() as Record<string, unknown> & Plan;
    spoil(p);
    expect(() => parsePlan(p)).toThrow(message);
  });
  it('rejects files that are not plans', () => {
    expect(() => parsePlanFile('nope')).toThrow('not valid JSON');
    for (const x of ['null', '[]', '3', '{}']) expect(() => parsePlanFile(x)).toThrow(InputError);
  });
});
