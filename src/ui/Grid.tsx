import { useLayoutEffect, useMemo, useRef, useState } from 'preact/hooks';
import { isMet, requestsInPlan } from '../core/fairness';
import { planDates, WEEKDAYS, type Broken } from '../core/rules';
import { showDate, showRange, weekday } from '../core/time';
import { cellKey, type Plan } from '../core/types';

/** Day shifts take light tints in order, nights dark ones, so the grid reads like a day. */
export function shiftClass(plan: Plan, id: string | undefined) {
  const s = plan.shifts.find((x) => x.id === id);
  if (!s) return '';
  const n = plan.shifts.filter((x) => x.night === s.night).indexOf(s) % 4;
  return `${s.night ? 'night' : 'day'}${n}`;
}

interface Props {
  plan: Plan;
  broken: Broken[];
  empty: boolean;
  onOpen: (date: string, personId: string) => void;
}

export function Grid({ plan, broken, empty, onOpen }: Props) {
  const all = useMemo(() => planDates(plan), [plan.start, plan.weeks]);
  const [view, setView] = useState<'all' | number>(() =>
    matchMedia('(max-width: 760px)').matches ? 0 : 'all',
  );
  const week = view === 'all' ? null : Math.min(view, plan.weeks - 1);
  const dates = week === null ? all : all.slice(week * 7, week * 7 + 7);
  const [focus, setFocus] = useState<[number, number]>([0, 0]);
  const row = Math.min(focus[0], plan.people.length - 1);
  const column = Math.min(focus[1], dates.length - 1);
  const body = useRef<HTMLTableSectionElement>(null);
  const moved = useRef(false);

  useLayoutEffect(() => {
    if (!moved.current) return;
    moved.current = false;
    body.current?.querySelector<HTMLElement>('[tabindex="0"]')?.focus();
  });

  const faults = useMemo(() => {
    const map = new Map<string, string[]>();
    for (const b of broken) for (const c of b.cells) map.set(c, [...(map.get(c) ?? []), b.message]);
    return map;
  }, [broken]);
  const locked = new Set(plan.locked);
  const holidays = new Set(plan.holidays);
  const names = new Map(plan.shifts.map((s) => [s.id, s]));

  const onKey = (e: KeyboardEvent) => {
    const step: Record<string, [number, number]> = {
      ArrowUp: [-1, 0],
      ArrowDown: [1, 0],
      ArrowLeft: [0, -1],
      ArrowRight: [0, 1],
      Home: [0, -column],
      End: [0, dates.length - 1 - column],
      PageUp: [0, -7],
      PageDown: [0, 7],
    };
    const by = step[e.key];
    if (!by) return;
    e.preventDefault();
    const next = column + by[1];
    if (week !== null && (next < 0 || next >= 7)) {
      const to = week + Math.sign(by[1]);
      if (to < 0 || to >= plan.weeks) return;
      setView(to);
      if (Math.abs(by[1]) === 1) setFocus([row, next < 0 ? 6 : 0]);
      moved.current = true;
      return;
    }
    moved.current = true;
    setFocus([
      Math.max(0, Math.min(plan.people.length - 1, row + by[0])),
      Math.max(0, Math.min(dates.length - 1, next)),
    ]);
  };

  const dayClass = (date: string) =>
    [
      weekday(date) >= 5 ? 'weekend' : '',
      holidays.has(date) ? 'holiday' : '',
      (all.indexOf(date) % 7 === 0 && 'week-start') || '',
    ].join(' ');
  const wide = week !== null;

  return (
    <section class="rota" aria-labelledby="rota-title">
      <div class="rota-head">
        <h2 id="rota-title">
          {week === null
            ? `All ${plan.weeks} weeks`
            : `Week ${week + 1} of ${plan.weeks}, ${showRange(dates[0]!, dates[6]!)}`}
        </h2>
        <div class="views">
          {wide && (
            <>
              <button
                type="button"
                disabled={week === 0}
                onClick={() => {
                  setView(week - 1);
                }}
              >
                Previous<span class="sr"> week</span>
              </button>
              <button
                type="button"
                disabled={week === plan.weeks - 1}
                onClick={() => {
                  setView(week + 1);
                }}
              >
                Next<span class="sr"> week</span>
              </button>
            </>
          )}
          <button
            type="button"
            onClick={() => {
              setView(wide ? 'all' : Math.floor(column / 7));
            }}
          >
            {wide ? 'All weeks' : 'Week by week'}
          </button>
        </div>
      </div>
      {empty && <p>No rota yet. Build one, or choose a cell to fill it in by hand.</p>}
      <div class={`scroll ${wide ? 'wide' : 'dense'}`}>
        <table role="grid" aria-labelledby="rota-title" onKeyDown={onKey}>
          <thead>
            <tr>
              <th scope="col" class="name">
                <span class="sr">Name</span>
              </th>
              {dates.map((date) => (
                <th
                  key={date}
                  scope="col"
                  class={dayClass(date)}
                  aria-label={`${showDate(date)}${holidays.has(date) ? ', holiday' : ''}`}
                >
                  <span class="wd">
                    {wide ? WEEKDAYS[weekday(date)] : WEEKDAYS[weekday(date)]![0]}
                  </span>
                  <span class="dn">{Number(date.slice(8))}</span>
                  {(wide || all.indexOf(date) % 7 === 0) && (
                    <span class="mo">{showDate(date).slice(-3)}</span>
                  )}
                </th>
              ))}
            </tr>
          </thead>
          <tbody ref={body}>
            {plan.people.map((p, r) => {
              const asked = new Map(requestsInPlan(plan, p).map((q) => [q.date, q]));
              return (
                <tr key={p.id}>
                  <th scope="row" class="name">
                    {p.name}
                  </th>
                  {dates.map((date, c) => {
                    const key = cellKey(date, p.id);
                    const shift = names.get(plan.rota[key] ?? '');
                    const away = p.leave.some((l) => date >= l.from && date <= l.to);
                    const never = p.offDays.includes(weekday(date));
                    const request = asked.get(date);
                    const refusedHere = request && !isMet(plan, p, request);
                    const fault = faults.get(key);
                    const label = [
                      `${p.name}, ${showDate(date)}: ${shift ? shift.name : away ? 'on leave' : never ? 'never available' : 'off'}`,
                      locked.has(key) && 'locked',
                      request && (refusedHere && !empty ? 'request not met' : 'has a request'),
                      fault && `breaks a rule: ${fault.join('; ')}`,
                    ]
                      .filter(Boolean)
                      .join('. ');
                    return (
                      <td key={date} role="gridcell" class={dayClass(date)}>
                        <button
                          type="button"
                          tabIndex={r === row && c === column ? 0 : -1}
                          class={[
                            'cell',
                            shiftClass(plan, shift?.id),
                            away ? 'away' : never ? 'never' : '',
                            locked.has(key) ? 'locked' : '',
                            request ? (refusedHere && !empty ? 'refused' : 'asked') : '',
                            fault ? 'fault' : '',
                          ].join(' ')}
                          aria-label={label}
                          title={label}
                          onClick={() => {
                            setFocus([r, c]);
                            onOpen(date, p.id);
                          }}
                        >
                          {shift?.code}
                        </button>
                      </td>
                    );
                  })}
                </tr>
              );
            })}
          </tbody>
          <tfoot>
            {plan.shifts.map((s) => (
              <tr key={s.id}>
                <th scope="row" class="name">
                  {s.name}
                </th>
                {dates.map((date) => {
                  const need = s.need[weekday(date)]!;
                  const have = plan.people.filter(
                    (p) => plan.rota[cellKey(date, p.id)] === s.id,
                  ).length;
                  const bad = !empty && broken.some((b) => b.shiftId === s.id && b.date === date);
                  return (
                    <td
                      key={date}
                      role="gridcell"
                      class={`${dayClass(date)} ${bad ? 'short' : ''}`}
                      title={`${s.name}, ${showDate(date)}: ${have} of ${need}`}
                    >
                      {have}
                      <span class="sr">
                        {' '}
                        of {need}
                        {bad ? ', cover rule broken' : ''}
                      </span>
                      {bad && wide && <span aria-hidden="true">/{need}</span>}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tfoot>
        </table>
      </div>
      <ul class="legend">
        {plan.shifts.map((s) => (
          <li key={s.id}>
            <span class={`cell ${shiftClass(plan, s.id)}`} aria-hidden="true">
              {s.code}
            </span>
            {s.name} {s.start} to {s.end}
          </li>
        ))}
        {(
          [
            ['away', 'Leave'],
            ['never', 'Never available'],
            ['locked', 'Locked'],
            ['asked', 'Request'],
            ['refused', 'Request not met'],
            ['fault', 'Breaks a rule'],
          ] as const
        ).map(([name, label]) => (
          <li key={name}>
            <span class={`cell ${name}`} aria-hidden="true" />
            {label}
          </li>
        ))}
      </ul>
    </section>
  );
}
