/** The four burdens the ledger counts. */
export const CATEGORIES = ['all', 'nights', 'weekends', 'holidays'] as const;
export type Category = (typeof CATEGORIES)[number];
export type Counts = Record<Category, number>;

/** `need` and `offDays` count weekdays from Monday = 0. Dates are ISO `YYYY-MM-DD`. */
export interface Shift {
  id: string;
  name: string;
  /** One or two characters shown in the grid. */
  code: string;
  /** Local wall-clock times. An end at or before the start is on the next day. */
  start: string;
  end: string;
  night: boolean;
  need: number[];
  /** At least `skilled` of the people on the shift must have `skill`. */
  skill: string | null;
  skilled: number;
}

export interface Request {
  date: string;
  kind: 'off' | 'work';
  /** null means any shift that day. */
  shiftId: string | null;
}

export interface Person {
  id: string;
  name: string;
  skills: string[];
  /** Size of this person's fair share, in percent. 100 is a full share. */
  share: number;
  offDays: number[];
  maxPerWeek: number | null;
  maxTotal: number | null;
  leave: { from: string; to: string }[];
  requests: Request[];
  /**
   * The gap this person starts with: how far above (+) or below (−) their fair share the earlier
   * rotas left them. Someone new, or level with the others, has 0.
   */
  carry: Counts;
}

/** A shift worked before this rota starts. Used for rest and days in a row. */
export interface Past {
  personId: string;
  date: string;
  start: string;
  end: string;
}

export interface Plan {
  version: 1;
  id: string;
  title: string;
  sample: boolean;
  start: string;
  weeks: number;
  timeZone: string;
  holidays: string[];
  shifts: Shift[];
  people: Person[];
  rules: { minRestHours: number; maxConsecutiveDays: number };
  weights: Counts & { requests: number };
  history: Past[];
  seed: number;
  /** cellKey(date, personId) → shift id. A missing key is a day off. */
  rota: Record<string, string>;
  /** Cell keys the solver must leave as they are. */
  locked: string[];
}

export const cellKey = (date: string, personId: string) => `${date}|${personId}`;
