import { describe, expect, it } from 'vitest';
import {
  addDays,
  isIsoDate,
  isTime,
  isTimeZone,
  shiftSpan,
  toInstant,
  weekday,
} from '../src/core/time';

const utc = (date: string, time: string, zone: string) =>
  new Date(toInstant(date, time, zone)).toISOString();

describe('local time to UTC', () => {
  it('follows the two worked examples in RFC 5545, section 3.3.5', () => {
    // A time that occurs twice is the first occurrence: 1:30 EDT.
    expect(utc('2007-11-04', '01:30', 'America/New_York')).toBe('2007-11-04T05:30:00.000Z');
    // A time that is skipped uses the offset before the gap: 3:30 EDT.
    expect(utc('2007-03-11', '02:30', 'America/New_York')).toBe('2007-03-11T07:30:00.000Z');
  });
  it('is right on both sides of a change, and in zones with other offsets', () => {
    expect(utc('2027-03-27', '22:00', 'Europe/Berlin')).toBe('2027-03-27T21:00:00.000Z');
    expect(utc('2027-03-28', '07:30', 'Europe/Berlin')).toBe('2027-03-28T05:30:00.000Z');
    expect(utc('2027-01-01', '00:00', 'Asia/Kathmandu')).toBe('2026-12-31T18:15:00.000Z');
    // Lord Howe Island moves its clocks by 30 minutes.
    expect(utc('2027-04-04', '12:00', 'Australia/Lord_Howe')).toBe('2027-04-04T01:30:00.000Z');
    expect(utc('2027-04-03', '12:00', 'Australia/Lord_Howe')).toBe('2027-04-03T01:00:00.000Z');
  });
  it('makes a night shift one hour shorter in spring and one hour longer in autumn', () => {
    const night = { start: '22:00', end: '07:00' };
    const length = (d: string) => {
      const s = shiftSpan(d, night, 'Europe/London');
      return (s.end - s.start) / 60;
    };
    expect([length('2027-03-20'), length('2027-03-27'), length('2027-10-30')]).toEqual([9, 8, 10]);
  });
  it('treats an end equal to the start as 24 hours', () => {
    const s = shiftSpan('2026-12-31', { start: '09:00', end: '09:00' }, 'UTC');
    expect(s.end - s.start).toBe(1440);
  });
});

describe('dates', () => {
  it('crosses month, year and leap-day boundaries', () => {
    expect(addDays('2028-02-28', 1)).toBe('2028-02-29');
    expect(addDays('2027-02-28', 1)).toBe('2027-03-01');
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
    expect(weekday('2027-03-01')).toBe(0);
    expect(weekday('2027-03-28')).toBe(6);
  });
  it('rejects what is not a real date, time or zone', () => {
    expect(['2027-02-29', '2027-13-01', '27-01-01', '2027-1-1', 5, null].map(isIsoDate)).toEqual(
      Array(6).fill(false),
    );
    expect(['24:00', '7:00', '07:60', ''].some(isTime)).toBe(false);
    expect(['Mars/Base', '', 3].some(isTimeZone)).toBe(false);
  });
});
