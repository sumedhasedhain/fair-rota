import { useMemo, useState } from 'preact/hooks';
import { ledger, reasonsForGap, requestsInPlan, isMet, type Entry } from '../core/fairness';
import { CATEGORIES, type Category, type Person, type Plan } from '../core/types';

export const LABELS: Record<Category, string> = {
  all: 'All shifts',
  nights: 'Nights',
  weekends: 'Weekends',
  holidays: 'Holidays',
};
export const signed = (n: number) =>
  Math.abs(n) < 0.05 ? '0' : `${n > 0 ? '+' : '−'}${Math.abs(n).toFixed(1)}`;

export function LedgerTable({ plan }: { plan: Plan }) {
  const book = useMemo(() => ledger(plan), [plan]);
  const [open, setOpen] = useState<string | null>(null);
  const rows = plan.people.map((p) => ({ p, row: book.get(p.id)! }));
  // One scale for the whole table, so that a longer bar always means a bigger gap.
  const scale = Math.max(
    2,
    ...rows.flatMap(({ row }) => CATEGORIES.map((c) => Math.abs(row[c].diff))),
  );
  const worst = (c: Category) =>
    rows.reduce((a, b) => (Math.abs(b.row[c].diff) > Math.abs(a.row[c].diff) ? b : a));

  return (
    <section aria-labelledby="ledger-title">
      <h2 id="ledger-title">Fairness ledger</h2>
      <p>
        Each figure is what a person has carried, this rota and earlier load together, against their
        fair share. The bar shows the gap: right is more than their share, left is less. Open a name
        for the sum.
      </p>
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
                    </th>
                    {CATEGORIES.map((c) => (
                      <td key={c}>
                        <Balance entry={row[c]} scale={scale} />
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

function Balance({ entry, scale }: { entry: Entry; scale: number }) {
  const width = `${(Math.min(1, Math.abs(entry.diff) / scale) * 50).toFixed(1)}%`;
  return (
    <div class="balance">
      <span class="figures">
        <b>{entry.total}</b> <span class="of">of {entry.share.toFixed(1)}</span>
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

function Sums({ plan, p, row }: { plan: Plan; p: Person; row: Record<Category, Entry> }) {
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
            <strong>{LABELS[c]}:</strong> carried over {e.carry} + this rota {e.now} = {e.total}.
            Fair share {e.share.toFixed(1)}, so {signed(e.diff)}.
            {Math.abs(e.diff) >= 1 &&
              (why.length > 0
                ? ` ${p.name} ${why.join('; ')}.`
                : ' No single limit on this person explains the gap.')}
          </li>
        );
      })}
    </ul>
  );
}
