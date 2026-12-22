import { useState } from 'preact/hooks';
import { WEEKDAYS } from '../core/rules';
import { showDate } from '../core/time';
import { CATEGORIES, type Shift } from '../core/types';
import { Field, newId, numberOf } from './fields';
import { LABELS } from './LedgerTable';
import type { Store } from './store';

const zones = Intl.supportedValuesOf('timeZone');

export function Setup({ store }: { store: Store }) {
  const { plan, change } = store;
  const [holiday, setHoliday] = useState('');
  const editShift = (id: string, f: (s: Shift) => void) =>
    change((d) => {
      f(d.shifts.find((s) => s.id === id)!);
    });
  const addShift = () => {
    // The next free letter keeps the short code different from the others.
    const used = new Set(plan.shifts.map((s) => s.code.toLowerCase()));
    const code = [...'DABCEFGHIJ'].find((c) => !used.has(c.toLowerCase()))!;
    change((d) =>
      d.shifts.push({
        id: newId('s'),
        name: plan.shifts.length === 0 ? 'Day' : `Shift ${code}`,
        code,
        start: '09:00',
        end: '17:00',
        night: false,
        need: [1, 1, 1, 1, 1, 0, 0],
        skill: null,
        skilled: 0,
      }),
    );
  };
  return (
    <>
      <h2>This rota</h2>
      <div class="fields">
        <Field label="Title" value={plan.title} onCommit={(v) => change((d) => (d.title = v))} />
        <Field
          label="First day"
          type="date"
          value={plan.start}
          onCommit={(v) => change((d) => (d.start = v))}
        />
        <Field
          label="Weeks"
          type="number"
          min={1}
          max={12}
          value={plan.weeks}
          onCommit={(v) => change((d) => (d.weeks = numberOf(v)))}
        />
        <Field
          label="Time zone"
          value={plan.timeZone}
          list="zones"
          onCommit={(v) => change((d) => (d.timeZone = v.trim()))}
        />
        <datalist id="zones">
          {zones.map((z) => (
            <option key={z} value={z} />
          ))}
        </datalist>
      </div>

      <h2>Shifts</h2>
      {plan.shifts.length === 0 && <p>No shifts yet.</p>}
      {plan.shifts.map((s) => (
        <fieldset key={s.id} class="shift">
          <legend>{s.name}</legend>
          <div class="fields">
            <Field
              label="Name"
              value={s.name}
              onCommit={(v) => editShift(s.id, (d) => (d.name = v))}
            />
            <Field
              label="Short code"
              value={s.code}
              onCommit={(v) => editShift(s.id, (d) => (d.code = v))}
            />
            <Field
              label="Start"
              type="time"
              value={s.start}
              onCommit={(v) => editShift(s.id, (d) => (d.start = v))}
            />
            <Field
              label={s.end <= s.start ? 'End, next day' : 'End'}
              type="time"
              value={s.end}
              onCommit={(v) => editShift(s.id, (d) => (d.end = v))}
            />
            <Field
              label="Skill needed"
              value={s.skill}
              placeholder="none"
              onCommit={(v) =>
                editShift(s.id, (d) => {
                  d.skill = v.trim() || null;
                  d.skilled = d.skill === null ? 0 : Math.max(1, d.skilled);
                })
              }
            />
            {s.skill !== null && (
              <Field
                label={`People with “${s.skill}”`}
                type="number"
                min={0}
                max={20}
                value={s.skilled}
                onCommit={(v) => editShift(s.id, (d) => (d.skilled = numberOf(v)))}
              />
            )}
          </div>
          <div class="needs" role="group" aria-label={`${s.name}: people needed each day`}>
            {WEEKDAYS.map((day, i) => (
              <Field
                key={day}
                label={day}
                type="number"
                min={0}
                max={20}
                value={s.need[i]!}
                onCommit={(v) => editShift(s.id, (d) => (d.need[i] = numberOf(v)))}
              />
            ))}
          </div>
          <label class="check">
            <input
              type="checkbox"
              checked={s.night}
              onChange={() => editShift(s.id, (d) => (d.night = !d.night))}
            />
            Counts as a night
          </label>
          <button
            type="button"
            class="quiet danger"
            onClick={() =>
              change((d) => {
                d.shifts = d.shifts.filter((x) => x.id !== s.id);
                for (const p of d.people) p.requests = p.requests.filter((r) => r.shiftId !== s.id);
              }, `Removed ${s.name}. Undo on the Rota page brings it back.`)
            }
          >
            Remove {s.name}
          </button>
        </fieldset>
      ))}
      <button type="button" disabled={plan.shifts.length >= 8} onClick={addShift}>
        Add a shift
      </button>

      <h2>Hard rules</h2>
      <p>
        A built rota never breaks these. They are your limits, not the law: check the working-time
        rules that apply to you.
      </p>
      <div class="fields">
        <Field
          label="Least rest between shifts, hours"
          type="number"
          min={0}
          max={72}
          step={0.5}
          value={plan.rules.minRestHours}
          onCommit={(v) => change((d) => (d.rules.minRestHours = numberOf(v)))}
        />
        <Field
          label="Most days in a row"
          type="number"
          min={1}
          max={14}
          value={plan.rules.maxConsecutiveDays}
          onCommit={(v) => change((d) => (d.rules.maxConsecutiveDays = numberOf(v)))}
        />
      </div>

      <h2>What counts most</h2>
      <p>From 0, does not matter, to 10. The build spreads the heavier ones more evenly.</p>
      <div class="fields">
        {CATEGORIES.map((c) => (
          <Field
            key={c}
            label={LABELS[c]}
            type="number"
            min={0}
            max={10}
            value={plan.weights[c]}
            onCommit={(v) => change((d) => (d.weights[c] = numberOf(v)))}
          />
        ))}
        <Field
          label="Requests"
          type="number"
          min={0}
          max={10}
          value={plan.weights.requests}
          onCommit={(v) => change((d) => (d.weights.requests = numberOf(v)))}
        />
      </div>

      <h2>Holidays</h2>
      <p>Shifts that start on these dates count as holiday shifts.</p>
      {plan.holidays.length > 0 && (
        <ul class="leave">
          {plan.holidays.map((h) => (
            <li key={h}>
              {showDate(h)} {h.slice(0, 4)}{' '}
              <button
                type="button"
                class="quiet"
                aria-label={`Remove holiday ${showDate(h)}`}
                onClick={() => change((d) => (d.holidays = d.holidays.filter((x) => x !== h)))}
              >
                Remove
              </button>
            </li>
          ))}
        </ul>
      )}
      <div class="fields">
        <Field label="Date" type="date" value={holiday} onCommit={setHoliday} />
        <button
          type="button"
          disabled={!holiday}
          onClick={() => {
            if (change((d) => d.holidays.push(holiday))) setHoliday('');
          }}
        >
          Add holiday
        </button>
      </div>
    </>
  );
}
