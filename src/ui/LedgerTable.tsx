import { useMemo, useState } from 'preact/hooks';
import {
  isMet,
  ledger,
  reasonsForGap,
  requestsInPlan,
  shiftLengths,
  type Entry,
  type Row,
} from '../core/fairness';
import { CATEGORIES, type Category, type Person, type Plan } from '../core/types';

export const LABELS: Record<Category, string> = {
  all: 'All shifts',
  nights: 'Nights',
  weekends: 'Weekends',
  holidays: 'Holidays',
};
export const signed = (n: number) =>
  Math.abs(n) < 0.05 ? '0' : `${n > 0 ? '+' : '−'}${Math.abs(n).toFixed(1)}`;

/** A plain number to one decimal, with a real minus sign. */
export const amount = (n: number) => (n < -0.05 ? '−' : '') + Math.abs(n).toFixed(1);
export const showHours = (n: number) => `${Math.round(n * 10) / 10} h`;

export function LedgerTable({ plan }: { plan: Plan }) {
  const book = useMemo(() => ledger(plan), [plan]);
  const [open, setOpen] = useState<string | null>(null);
  const rows = plan.people.map((p) => ({ p, row: book.get(p.id)! }));
  // One scale for the whole table, so that a longer bar always means a bigger gap.
  const scale = Math.max(
    2,
    ...rows.flatMap(({ row }) => CATEGORIES.map((c) => Math.abs(row[c].diff))),
  );
  const [short, long] = shiftLengths(plan);
  const longest = rows.reduce((a, b) =>
    Math.abs(b.row.hours.diff) > Math.abs(a.row.hours.diff) ? b : a,
  );
  const worst = (c: Category) =>
    rows.reduce((a, b) => (Math.abs(b.row[c].diff) > Math.abs(a.row[c].diff) ? b : a));

  return (
    <section aria-labelledby="ledger-title">
      <h2 id="ledger-title">Fairness ledger</h2>
      <p>
        Each figure is what a person does in this rota, of what would bring them level: an even
        split, less the gap they start with. The bar shows the gap that is left. Right is more than
        their share, left is less. Open a name for the sum.
      </p>
      {short < long && (
        <p class="caution">
          The build balances the number of shifts, not hours. Shifts here last from {short} h to{' '}
          {long} h, so look at the hours too.
        </p>
      )}
      <div class="scroll">
        <table class="ledger">
          <thead>
            <tr>
              <th scope="col">Name</th>
              {CATEGORIES.map((c) => {
                const w = worst(c);
                return (
                  <th scope="col" key={c}>
                    {LABELS[c]}
                    <span class="worst">
                      {Math.abs(w.row[c].diff) < 0.05
                        ? 'no gaps'
                        : `widest ${signed(w.row[c].diff)}, ${w.p.name}`}
                    </span>
                    {c === 'all' && short < long && (
                      <span class="worst">
                        hours: widest {signed(longest.row.hours.diff)}, {longest.p.name}
                      </span>
                    )}
                  </th>
                );
              })}
              <th scope="col" class="met">
                Requests met
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.map(({ p, row }) => {
              const asked = requestsInPlan(plan, p);
              return (
                <>
                  <tr key={p.id}>
                    <th scope="row">
                      <button
                        type="button"
                        class="link"
                        aria-expanded={open === p.id}
                        onClick={() => {
                          setOpen(open === p.id ? null : p.id);
                        }}
                      >
                        {p.name}
                      </button>
                      {asked.length > 0 && (
                        <span class="met-small">
                          {asked.filter((r) => isMet(plan, p, r)).length} of {asked.length} requests
                          met
                        </span>
                      )}
                    </th>
                    {CATEGORIES.map((c) => (
                      <td key={c}>
                        <Balance
                          entry={row[c]}
                          scale={scale}
                          hours={c === 'all' ? row.hours.now : null}
                        />
                      </td>
                    ))}
                    <td class="met">
                      {asked.length === 0
                        ? 'none asked'
                        : `${asked.filter((r) => isMet(plan, p, r)).length} of ${asked.length}`}
                    </td>
                  </tr>
                  {open === p.id && (
                    <tr key={`${p.id}-more`} class="more">
                      <td colSpan={CATEGORIES.length + 2}>
                        <Sums plan={plan} p={p} row={row} />
                      </td>
                    </tr>
                  )}
                </>
              );
            })}
          </tbody>
        </table>
      </div>
    </section>
  );
}

interface BalanceProps {
  entry: Entry;
  scale: number;
  hours: number | null;
}

function Balance({ entry, scale, hours }: BalanceProps) {
  const width = `${(Math.min(1, Math.abs(entry.diff) / scale) * 50).toFixed(1)}%`;
  return (
    <div class="balance">
      <span class="figures">
        <b>{entry.now}</b> <span class="of">of {amount(entry.aim)}</span>
        {hours !== null && <span class="hours">{showHours(hours)}</span>}
      </span>
      <span class="gap">{signed(entry.diff)}</span>
      <span class="track" aria-hidden="true">
        <span
          class={entry.diff > 0 ? 'over' : 'under'}
          style={entry.diff > 0 ? { left: '50%', width } : { right: '50%', width }}
        />
      </span>
    </div>
  );
}

function Sums({ plan, p, row }: { plan: Plan; p: Person; row: Row }) {
  const asked = requestsInPlan(plan, p);
  return (
    <ul>
      {asked.length > 0 && (
        <li>
          <strong>Requests:</strong> {asked.filter((r) => isMet(plan, p, r)).length} of{' '}
          {asked.length} met.
        </li>
      )}
      {CATEGORIES.map((c) => {
        const e = row[c];
        const why = Math.abs(e.diff) >= 1 ? reasonsForGap(plan, p, c) : [];
        return (
          <li key={c}>
            <strong>{LABELS[c]}:</strong> an even split is {amount(e.share)}
            {Math.abs(e.before) >= 0.05 &&
              `, less the gap of ${signed(e.before)} at the start, so ${amount(e.aim)}`}
            . This rota gives {e.now}, so the gap is now {signed(e.diff)}.
            {Math.abs(e.diff) >= 1 &&
              (why.length > 0
                ? ` ${p.name} ${why.join('; ')}.`
                : ' No single limit on this person explains the gap.')}
          </li>
        );
      })}
      <li>
        <strong>Hours:</strong> {showHours(row.hours.now)} in this rota. An even split is{' '}
        {showHours(row.hours.share)}, so {signed(row.hours.diff)} h. Hours are shown, not balanced,
        and are not carried into the next rota.
      </li>
    </ul>
  );
}
