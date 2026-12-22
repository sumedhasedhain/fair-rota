import { memo } from 'preact/compat';
import { ledger } from '../core/fairness';
import { planDates, WEEKDAYS, type Broken } from '../core/rules';
import { showRange, weekday } from '../core/time';
import { CATEGORIES, cellKey, type Plan } from '../core/types';
import { shiftClass } from './Grid';
import { amount, LABELS, showHours, signed } from './LedgerTable';

/** Only visible on paper: four weeks to a table, so that the letters stay readable. */
export const PrintSheet = memo(({ plan, broken }: { plan: Plan; broken: Broken[] }) => {
  const dates = planDates(plan);
  const parts = Array.from({ length: Math.ceil(plan.weeks / 4) }, (_, i) =>
    dates.slice(i * 28, i * 28 + 28),
  );
  const book = ledger(plan);
  return (
    <div class="paper">
      {parts.map((days, i) => (
        <section key={days[0]}>
          <h1>
            {plan.title}, {showRange(days[0]!, days.at(-1)!)} {days[0]!.slice(0, 4)}
            {plan.sample && ' (sample data)'}
          </h1>
          {i === 0 && broken.length > 0 && (
            <p class="warning">
              This rota breaks {broken.length} {broken.length === 1 ? 'rule' : 'rules'}:{' '}
              {broken
                .slice(0, 5)
                .map((b) => b.message)
                .join('. ')}
              {broken.length > 5 && `. And ${broken.length - 5} more`}.
            </p>
          )}
          <table>
            <thead>
              <tr>
                <th>Name</th>
                {days.map((d) => (
                  <th key={d} class={weekday(d) >= 5 || plan.holidays.includes(d) ? 'weekend' : ''}>
                    {WEEKDAYS[weekday(d)]!.slice(0, 2)}
                    <br />
                    {Number(d.slice(8))}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {plan.people.map((p) => (
                <tr key={p.id}>
                  <th>{p.name}</th>
                  {days.map((d) => {
                    const id = plan.rota[cellKey(d, p.id)];
                    return (
                      <td
                        key={d}
                        class={`${shiftClass(plan, id)} ${weekday(d) >= 5 ? 'weekend' : ''}`}
                      >
                        {plan.shifts.find((s) => s.id === id)?.code}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
          <p>
            {plan.shifts.map((s) => `${s.code} = ${s.name}, ${s.start} to ${s.end}`).join('.  ')}.
          </p>
        </section>
      ))}
      <section>
        <h1>{plan.title}: fairness ledger</h1>
        <table>
          <thead>
            <tr>
              <th>Name</th>
              {CATEGORIES.map((c) => (
                <th key={c}>{LABELS[c]}: done, aim, gap</th>
              ))}
              <th>Hours</th>
            </tr>
          </thead>
          <tbody>
            {plan.people.map((p) => (
              <tr key={p.id}>
                <th>{p.name}</th>
                {CATEGORIES.map((c) => {
                  const e = book.get(p.id)![c];
                  return (
                    <td key={c}>
                      {e.now}, {amount(e.aim)}, {signed(e.diff)}
                    </td>
                  );
                })}
                <td>{showHours(book.get(p.id)!.hours.now)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <p>
          Aim: an even split of this rota, less the gap from earlier rotas. Hours are shown, not
          balanced. Not legal advice.
        </p>
      </section>
    </div>
  );
});
