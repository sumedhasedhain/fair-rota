import { useEffect, useMemo, useRef } from 'preact/hooks';
import { unfairness } from '../core/fairness';
import { brokenSet } from '../core/refusals';
import { findBroken } from '../core/rules';
import { showDate } from '../core/time';
import { cellKey, type Plan, type Request } from '../core/types';
import { shiftClass } from './Grid';
import type { Store } from './store';

interface Props {
  store: Store;
  date: string;
  personId: string;
  onClose: () => void;
}

const withCell = (plan: Plan, key: string, shiftId: string | null): Plan => ({
  ...plan,
  rota: Object.fromEntries([
    ...Object.entries(plan.rota).filter(([k]) => k !== key),
    ...(shiftId === null ? [] : [[key, shiftId]]),
  ]) as Plan['rota'],
});

export function CellDialog({ store, date, personId, onClose }: Props) {
  const { plan } = store;
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    dialog.current?.showModal();
  }, []);
  const person = plan.people.find((p) => p.id === personId);
  const key = cellKey(date, personId);
  const current = plan.rota[key] ?? null;

  // What each choice would do is worked out before it is made.
  const options = useMemo(() => {
    const before = brokenSet(plan);
    const score = unfairness(plan);
    return [null, ...plan.shifts].map((s) => {
      const next = withCell(plan, key, s?.id ?? null);
      const after = findBroken(next);
      return {
        id: s?.id ?? null,
        name: s?.name ?? 'Off',
        code: s?.code ?? '',
        breaks: after.filter((b) => !before.has(`${b.rule}|${b.message}`)).map((b) => b.message),
        fixes: after.length < before.size,
        change: unfairness(next) - score,
      };
    });
  }, [plan, key]);
  if (!person) return null;

  const now = findBroken(plan)
    .filter((b) => b.cells.includes(key))
    .map((b) => b.message);
  const request = person.requests.find((r) => r.date === date);
  const requestValue = request ? `${request.kind}|${request.shiftId ?? ''}` : '';
  const locked = plan.locked.includes(key);

  const choose = (shiftId: string | null) =>
    store.change((d) => {
      Reflect.deleteProperty(d.rota, key);
      if (shiftId !== null) d.rota[key] = shiftId;
      if (!d.locked.includes(key)) d.locked.push(key);
    });
  const ask = (value: string) =>
    store.change((d) => {
      const p = d.people.find((x) => x.id === personId)!;
      p.requests = p.requests.filter((r) => r.date !== date);
      const [kind, shiftId] = value.split('|');
      if (kind) p.requests.push({ date, kind: kind as Request['kind'], shiftId: shiftId || null });
    });

  return (
    <dialog ref={dialog} aria-labelledby="cell-title" onClose={onClose}>
      <h2 id="cell-title">
        {person.name}, {showDate(date)}
      </h2>
      {now.length > 0 && (
        <ul class="faults">
          {now.map((m) => (
            <li key={m}>{m}</li>
          ))}
        </ul>
      )}
      <fieldset class="choices">
        <legend>Shift</legend>
        {options.map((o) => (
          <label key={o.name} class={o.id === current ? 'chosen' : ''}>
            <input
              type="radio"
              name="shift"
              checked={o.id === current}
              onChange={() => {
                choose(o.id);
              }}
            />
            <span class={`cell ${shiftClass(plan, o.id ?? undefined)}`} aria-hidden="true">
              {o.code}
            </span>
            <span>
              <strong>{o.name}</strong>
              {o.id !== current &&
                (o.breaks.length > 0 ? (
                  <span class="breaks">
                    Breaks: {o.breaks.slice(0, 3).join('. ')}
                    {o.breaks.length > 3 && `. And ${o.breaks.length - 3} more`}
                  </span>
                ) : (
                  <span class="fine">
                    {o.fixes ? 'Mends a broken rule' : 'Breaks nothing new'}
                    {Math.abs(o.change) > 0.05 && `, ${o.change > 0 ? 'less fair' : 'fairer'}`}
                  </span>
                ))}
            </span>
          </label>
        ))}
      </fieldset>
      <label class="check">
        <input
          type="checkbox"
          checked={locked}
          onChange={() =>
            store.change((d) => {
              d.locked = locked ? d.locked.filter((k) => k !== key) : [...d.locked, key];
            })
          }
        />
        Locked. The next build keeps this cell. A cell you change is locked for you.
      </label>
      <label class="field">
        Request
        <select
          value={requestValue}
          onChange={(e) => {
            ask(e.currentTarget.value);
          }}
        >
          <option value="">None</option>
          <option value="off|">Wants to be off</option>
          {plan.shifts.map((s) => (
            <option key={s.id} value={`off|${s.id}`}>
              Wants no {s.name}
            </option>
          ))}
          <option value="work|">Wants to work</option>
          {plan.shifts.map((s) => (
            <option key={s.id} value={`work|${s.id}`}>
              Wants {s.name}
            </option>
          ))}
        </select>
      </label>
      <form method="dialog">
        <button type="submit" class="primary">
          Done
        </button>
      </form>
    </dialog>
  );
}
