import { useState } from 'preact/hooks';
import { newPerson } from '../core/sample';
import { WEEKDAYS } from '../core/rules';
import { showRange } from '../core/time';
import { CATEGORIES, type Person } from '../core/types';
import { Field, newId, numberOf, numberOrNull } from './fields';
import { LABELS } from './LedgerTable';
import type { Store } from './store';

export function People({ store }: { store: Store }) {
  const { plan } = store;
  const [names, setNames] = useState('');
  const edit = (id: string) => (change: (p: Person) => void) =>
    store.change((d) => {
      change(d.people.find((p) => p.id === id)!);
    });
  const add = (e: Event) => {
    e.preventDefault();
    const list = names
      .split('\n')
      .map((n) => n.trim())
      .filter(Boolean);
    if (list.length === 0) return;
    if (
      store.change(
        (d) => d.people.push(...list.map((n) => newPerson(newId('p'), n))),
        `Added ${list.length === 1 ? list[0]! : `${list.length} people`}.`,
      )
    )
      setNames('');
  };
  return (
    <>
      <h2>People ({plan.people.length})</h2>
      <p>Open a name to set leave, limits, skills and earlier load.</p>
      <div class="people">
        {plan.people.map((p) => (
          <PersonForm
            key={p.id}
            p={p}
            edit={edit(p.id)}
            remove={() =>
              store.change((d) => {
                d.people = d.people.filter((x) => x.id !== p.id);
              }, `Removed ${p.name}. Undo on the Rota page brings them back.`)
            }
          />
        ))}
      </div>
      <form onSubmit={add} class="add">
        <label class="field">
          Add people, one name on each line
          <textarea
            rows={3}
            value={names}
            maxLength={6000}
            onInput={(e) => {
              setNames(e.currentTarget.value);
            }}
          />
        </label>
        <button type="submit" class="primary">
          Add
        </button>
      </form>
    </>
  );
}

const summary = (p: Person) =>
  [
    p.skills.join(', '),
    p.share !== 100 && `${p.share}% share`,
    p.maxPerWeek !== null && `at most ${p.maxPerWeek} a week`,
    p.maxTotal !== null && `at most ${p.maxTotal} in all`,
    p.offDays.length > 0 && `never ${p.offDays.map((d) => WEEKDAYS[d]).join(', ')}`,
    p.leave.length > 0 && `leave ${p.leave.map((l) => showRange(l.from, l.to)).join(', ')}`,
  ]
    .filter(Boolean)
    .join(' · ') || 'no limits';

interface FormProps {
  p: Person;
  edit: (change: (p: Person) => void) => boolean;
  remove: () => void;
}

function PersonForm({ p, edit, remove }: FormProps) {
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  return (
    <details class="person">
      <summary>
        <strong>{p.name}</strong> <span>{summary(p)}</span>
      </summary>
      <div class="fields">
        <Field label="Name" value={p.name} onCommit={(v) => edit((d) => (d.name = v))} />
        <Field
          label="Skills, with commas between"
          value={p.skills.join(', ')}
          onCommit={(v) =>
            edit((d) => {
              d.skills = v
                .split(',')
                .map((s) => s.trim())
                .filter(Boolean);
            })
          }
        />
        <Field
          label="Share of the work, %"
          type="number"
          min={1}
          max={200}
          value={p.share}
          onCommit={(v) => edit((d) => (d.share = numberOf(v)))}
        />
        <Field
          label="Most shifts a week"
          type="number"
          min={0}
          max={7}
          placeholder="no limit"
          value={p.maxPerWeek}
          onCommit={(v) => edit((d) => (d.maxPerWeek = numberOrNull(v)))}
        />
        <Field
          label="Most shifts in this rota"
          type="number"
          min={0}
          max={84}
          placeholder="no limit"
          value={p.maxTotal}
          onCommit={(v) => edit((d) => (d.maxTotal = numberOrNull(v)))}
        />
      </div>
      <fieldset class="days">
        <legend>Never works on</legend>
        {WEEKDAYS.map((name, i) => (
          <label key={name} class="check">
            <input
              type="checkbox"
              checked={p.offDays.includes(i)}
              onChange={() =>
                edit((d) => {
                  d.offDays = d.offDays.includes(i)
                    ? d.offDays.filter((x) => x !== i)
                    : [...d.offDays, i];
                })
              }
            />
            {name}
          </label>
        ))}
      </fieldset>
      <fieldset>
        <legend>Leave</legend>
        {p.leave.length > 0 && (
          <ul class="leave">
            {p.leave.map((l, i) => (
              <li key={`${l.from}${l.to}`}>
                {showRange(l.from, l.to)}{' '}
                <button
                  type="button"
                  class="quiet"
                  aria-label={`Remove leave ${showRange(l.from, l.to)}`}
                  onClick={() => edit((d) => d.leave.splice(i, 1))}
                >
                  Remove
                </button>
              </li>
            ))}
          </ul>
        )}
        <div class="fields">
          <Field label="First day" type="date" value={from} onCommit={setFrom} />
          <Field label="Last day" type="date" value={to} onCommit={setTo} />
          <button
            type="button"
            disabled={!from}
            onClick={() => {
              if (edit((d) => d.leave.push({ from, to: to || from }))) {
                setFrom('');
                setTo('');
              }
            }}
          >
            Add leave
          </button>
        </div>
      </fieldset>
      <fieldset>
        <legend>Gap at the start</legend>
        <p>
          How far above (+) or below (−) their share earlier rotas left this person. 0 for someone
          new.
        </p>
        <div class="fields">
          {CATEGORIES.map((c) => (
            <Field
              key={c}
              label={LABELS[c]}
              type="number"
              step={0.01}
              value={p.carry[c]}
              onCommit={(v) => edit((d) => (d.carry[c] = numberOf(v)))}
            />
          ))}
        </div>
      </fieldset>
      <button type="button" class="quiet danger" onClick={remove}>
        Remove {p.name}
      </button>
    </details>
  );
}
