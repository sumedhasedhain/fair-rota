import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { unfairness } from '../core/fairness';
import { newlyBroken, severity } from '../core/refusals';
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

const withCell = (plan: Plan, key: string, shiftId: string | null): Plan => {
  const rota = { ...plan.rota };
  if (shiftId === null) Reflect.deleteProperty(rota, key);
  else rota[key] = shiftId;
  return { ...plan, rota };
};

/** Nothing changes until Save, so arrow keys can pass over the choices without making them. */
export function CellDialog({ store, date, personId, onClose }: Props) {
  const { plan } = store;
  const dialog = useRef<HTMLDialogElement>(null);
  const person = plan.people.find((p) => p.id === personId)!;
  const key = cellKey(date, personId);
  const current = plan.rota[key] ?? null;
  const asked = person.requests.find((r) => r.date === date);
  const askedValue = asked ? `${asked.kind}|${asked.shiftId ?? ''}` : '';
  const wasLocked = plan.locked.includes(key);

  const [picked, setPicked] = useState<string | null>(current);
  const [locked, setLocked] = useState(wasLocked);
  const [request, setRequest] = useState(askedValue);

  useEffect(() => {
    dialog.current?.showModal();
  }, []);

  // What each choice would do is worked out before it is made.
  const { options, now } = useMemo(() => {
    const today = findBroken(plan);
    const before = severity(today);
    const score = unfairness(plan);
    return {
      now: today.filter((b) => b.cells.includes(key)).map((b) => b.message),
      options: [null, ...plan.shifts].map((s) => {
        const next = withCell(plan, key, s?.id ?? null);
        const broken = findBroken(next);
        const after = severity(broken);
        return {
          id: s?.id ?? null,
          name: s?.name ?? 'Off',
          code: s?.code ?? '',
          breaks: newlyBroken(before, broken).map((b) => b.message),
          mends: [...before].some(([k, amount]) => (after.get(k) ?? 0) < amount),
          change: unfairness(next) - score,
        };
      }),
    };
  }, [plan, key]);

  const save = (e: Event) => {
    e.preventDefault();
    if (picked !== current || locked !== wasLocked || request !== askedValue)
      store.change((d) => {
        if (picked === null) Reflect.deleteProperty(d.rota, key);
        else d.rota[key] = picked;
        d.locked = d.locked.filter((k) => k !== key);
        if (locked) d.locked.push(key);
        const p = d.people.find((x) => x.id === personId)!;
        p.requests = p.requests.filter((r) => r.date !== date);
        const [kind, shiftId] = request.split('|');
        if (kind)
          p.requests.push({ date, kind: kind as Request['kind'], shiftId: shiftId || null });
      });
    dialog.current?.close();
  };

  return (
    <dialog ref={dialog} aria-labelledby="cell-title" onClose={onClose}>
      <form onSubmit={save}>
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
            <label key={o.name} class={o.id === picked ? 'chosen' : ''}>
              <input
                type="radio"
                name="shift"
                checked={o.id === picked}
                onChange={() => {
                  setPicked(o.id);
                  setLocked(o.id !== current || wasLocked);
                }}
              />
              <span class={`cell ${shiftClass(plan, o.id ?? undefined)}`} aria-hidden="true">
                {o.code}
              </span>
              <span>
                <strong>{o.name}</strong>
                {o.id === current ? (
                  <span class="fine">As it is now</span>
                ) : o.breaks.length > 0 ? (
                  <span class="breaks">
                    Breaks: {o.breaks.slice(0, 3).join('. ')}
                    {o.breaks.length > 3 && `. And ${o.breaks.length - 3} more`}
                  </span>
                ) : (
                  <span class="fine">
                    {o.mends ? 'Mends a broken rule' : 'Breaks nothing new'}
                    {Math.abs(o.change) > 0.05 && `, ${o.change > 0 ? 'less fair' : 'fairer'}`}
                  </span>
                )}
              </span>
            </label>
          ))}
        </fieldset>
        <label class="check">
          <input
            type="checkbox"
            checked={locked}
            onChange={() => {
              setLocked(!locked);
            }}
          />
          Lock this cell, so that the next build keeps it
        </label>
        <label class="field">
          Request
          <select
            value={request}
            onChange={(e) => {
              setRequest(e.currentTarget.value);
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
        <div class="buttons">
          <button type="submit" class="primary">
            Save
          </button>
          <button
            type="button"
            onClick={() => {
              dialog.current?.close();
            }}
          >
            Cancel
          </button>
        </div>
      </form>
    </dialog>
  );
}
