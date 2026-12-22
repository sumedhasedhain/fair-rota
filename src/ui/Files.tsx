import { useState } from 'preact/hooks';
import { readPrevious, toCsv, withPrevious } from '../core/csv';
import { toIcs } from '../core/ics';
import { InputError, LIMITS, parsePlanFile } from '../core/parse';
import type { Broken } from '../core/rules';
import { emptyPlan, samplePlan } from '../core/sample';
import { addDays, isoDate, weekday } from '../core/time';
import { newId } from './fields';
import { download, type Store } from './store';

interface Props {
  store: Store;
  broken: Broken[];
  empty: boolean;
}

export function Files({ store, broken, empty }: Props) {
  const { plan } = store;
  const [who, setWho] = useState('');
  const slug =
    plan.title
      .normalize('NFKD')
      .replace(/[^\p{L}\p{N}]+/gu, '-')
      .replace(/^-|-$/g, '')
      .toLowerCase() || 'rota';
  const file = `${slug}-${plan.start}`;

  const read = (use: (content: string) => void) => async (e: Event) => {
    const input = e.currentTarget as HTMLInputElement;
    const chosen = input.files?.[0];
    if (!chosen) return;
    try {
      if (chosen.size > LIMITS.fileBytes)
        throw new InputError(`${chosen.name} is larger than ${LIMITS.fileBytes / 1e6} MB.`);
      use(await chosen.text());
    } catch (error) {
      if (!(error instanceof InputError) && !(error instanceof DOMException)) throw error;
      store.setError(`Nothing was changed. ${error.message}`);
    } finally {
      input.value = '';
    }
  };
  const startNew = () => {
    const today = isoDate(Math.floor(Date.now() / 86_400_000));
    const monday = addDays(today, 7 - weekday(today));
    const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
    store.replace(
      emptyPlan(newId('r'), monday, zone),
      'Started an empty rota. Undo on the Rota page brings the old one back.',
    );
  };

  return (
    <>
      <h2>Share the rota</h2>
      {empty && <p>There is no rota to share yet. Build one first.</p>}
      {!empty && broken.length > 0 && (
        <p class="message bad">
          <span>
            This rota breaks {broken.length} {broken.length === 1 ? 'rule' : 'rules'}. The printed
            page says so, but a CSV or calendar file cannot.
          </span>
        </p>
      )}
      <div class="actions">
        <div>
          <h3>Print</h3>
          <p>
            A4 landscape, four weeks to a table, with the ledger. Any browser can save it as PDF.
          </p>
          <button
            type="button"
            disabled={empty}
            onClick={() => {
              window.print();
            }}
          >
            Print
          </button>
        </div>
        <div>
          <h3>Spreadsheet</h3>
          <p>One line for each person and shift. The next rota can read this file back.</p>
          <button
            type="button"
            disabled={empty}
            onClick={() => {
              download(`${file}.csv`, 'text/csv;charset=utf-8', toCsv(plan));
            }}
          >
            Download CSV
          </button>
        </div>
        <div>
          <h3>Calendar</h3>
          <label class="field">
            For
            <select
              value={who}
              onChange={(e) => {
                setWho(e.currentTarget.value);
              }}
            >
              <option value="">Everyone</option>
              {plan.people.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </label>
          <button
            type="button"
            disabled={empty}
            onClick={() => {
              download(
                `${file}.ics`,
                'text/calendar;charset=utf-8',
                toIcs(plan, who || null, Date.now()),
              );
            }}
          >
            Download calendar
          </button>
        </div>
      </div>

      <h2>Carry on from the previous rota</h2>
      <p>
        Choose the CSV of the rota before this one. It replaces the carried-over load of everyone
        here, and its last days count towards rest and days in a row.
      </p>
      <label class="field file">
        Previous rota, CSV
        <input
          type="file"
          accept=".csv,text/csv"
          onChange={read((content) => {
            const previous = readPrevious(plan, content);
            store.replace(
              withPrevious(plan, previous),
              `Read ${previous.shifts} shifts from the previous rota.${
                previous.unknown.length > 0
                  ? ` Left out, because they are not in this rota: ${previous.unknown.slice(0, 10).join(', ')}${previous.unknown.length > 10 ? ` and ${previous.unknown.length - 10} more` : ''}.`
                  : ''
              }`,
            );
          })}
        />
      </label>

      <h2>Keep your work</h2>
      <p>
        The rota is saved in this browser as you go. Clearing browser data deletes it, so save a
        copy of anything that matters. The copy holds names, leave and requests.
      </p>
      <div class="fields">
        <button
          type="button"
          onClick={() => {
            download(`${file}.json`, 'application/json', JSON.stringify(plan, null, 1));
          }}
        >
          Save a copy
        </button>
        <label class="field file">
          Open a copy, JSON
          <input
            type="file"
            accept=".json,application/json"
            onChange={read((content) => {
              const next = parsePlanFile(content);
              store.replace(next, `Opened ${next.title}.`);
            })}
          />
        </label>
      </div>

      <h2>Start again</h2>
      <div class="fields">
        <button type="button" onClick={startNew}>
          Start an empty rota
        </button>
        <button
          type="button"
          onClick={() =>
            store.replace(samplePlan(), 'Loaded the sample clinic. Build it to see a rota.')
          }
        >
          Load the sample
        </button>
      </div>
    </>
  );
}
