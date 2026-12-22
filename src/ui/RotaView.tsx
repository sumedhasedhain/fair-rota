import { useMemo, useState } from 'preact/hooks';
import { refused, whyRefused, type Refused } from '../core/refusals';
import type { Broken } from '../core/rules';
import type { Conflict, ReasonKind } from '../core/explain';
import type { Plan } from '../core/types';
import type { Tab } from './App';
import { CellDialog } from './CellDialog';
import { Grid } from './Grid';
import { LedgerTable } from './LedgerTable';
import type { Store } from './store';

const STAGES = {
  search: 'Looking for a rota that keeps every rule',
  explain: 'No rota yet. Checking whether one can exist',
  improve: 'Every rule is kept. Making it fairer',
};

interface Props {
  store: Store;
  broken: Broken[];
  empty: boolean;
  go: (tab: Tab) => void;
}

export function RotaView({ store, broken, empty, go }: Props) {
  const { plan, building, outcome } = store;
  const [open, setOpen] = useState<{ date: string; personId: string } | null>(null);
  const missing = plan.people.length === 0 ? 'people' : plan.shifts.length === 0 ? 'setup' : null;

  if (missing)
    return (
      <section class="blank">
        <h2>{missing === 'people' ? 'Who is on this rota?' : 'Which shifts are there?'}</h2>
        <p>
          {missing === 'people'
            ? 'Add the people first. Leave, limits and skills can follow later.'
            : 'Add at least one shift, and say how many people it needs each day.'}
        </p>
        <button
          type="button"
          class="primary"
          onClick={() => {
            go(missing);
          }}
        >
          {missing === 'people' ? 'Add people' : 'Add shifts'}
        </button>
      </section>
    );

  return (
    <>
      <section class="bar" aria-label="Build">
        {building ? (
          <>
            <button type="button" onClick={store.cancel}>
              Cancel
            </button>
            <p role="status" class="working">
              {STAGES[building.stage]}
              {building.stage === 'improve' && `, ${Math.round(building.done * 100)}%`}
            </p>
          </>
        ) : (
          <>
            <button
              type="button"
              class="primary"
              onClick={() => {
                store.build();
              }}
            >
              Build rota
            </button>
            {!empty && (
              <button
                type="button"
                onClick={() => {
                  store.build((plan.seed + 1) % 4_294_967_296);
                }}
              >
                Try another
              </button>
            )}
            <label class="seed">
              Seed
              <input
                type="number"
                min={0}
                max={4294967295}
                value={plan.seed}
                onChange={(e) => {
                  const seed = Number(e.currentTarget.value);
                  store.change((d) => (d.seed = seed));
                }}
              />
            </label>
            <button type="button" disabled={!store.undo} onClick={() => store.undo?.()}>
              Undo
            </button>
          </>
        )}
        {!empty && <Verdict broken={broken} />}
      </section>

      {outcome && (
        <section class="clash" aria-labelledby="clash-title">
          {outcome.status === 'impossible' ? (
            <ConflictReport conflict={outcome.conflict} />
          ) : (
            <>
              <h2 id="clash-title">No rota found, and no proof that there is none</h2>
              <p>
                The search used up its steps. The closest try leaves {outcome.gaps} places empty.
                Loosen a rule, or try another seed.
              </p>
            </>
          )}
          <p>
            Your rota was not changed.{' '}
            <button
              type="button"
              onClick={() => {
                store.replace(
                  { ...plan, rota: outcome.partial },
                  `Filled what could be filled. ${outcome.gaps} places are still empty, and are marked in red.`,
                );
              }}
            >
              Fill what can be filled, leave {outcome.gaps} empty
            </button>
          </p>
        </section>
      )}

      {!empty && broken.length > 0 && (
        <details class="broken" open>
          <summary>
            {broken.length} broken {broken.length === 1 ? 'rule' : 'rules'}
          </summary>
          <ul>
            {broken.slice(0, 30).map((b) => (
              <li key={`${b.rule}${b.message}`}>
                {b.personId ? (
                  <button
                    type="button"
                    class="link"
                    onClick={() => {
                      setOpen({ date: b.date, personId: b.personId! });
                    }}
                  >
                    {b.message}
                  </button>
                ) : (
                  b.message
                )}
              </li>
            ))}
            {broken.length > 30 && <li>and {broken.length - 30} more, all marked in the grid</li>}
          </ul>
        </details>
      )}

      <Grid
        plan={plan}
        broken={broken}
        empty={empty}
        onOpen={(date, personId) => {
          setOpen({ date, personId });
        }}
      />

      {!empty && (
        <>
          <LedgerTable plan={plan} />
          <Requests plan={plan} />
        </>
      )}

      {open && (
        <CellDialog
          store={store}
          date={open.date}
          personId={open.personId}
          onClose={() => {
            setOpen(null);
          }}
        />
      )}
    </>
  );
}

function Verdict({ broken }: { broken: Broken[] }) {
  return broken.length === 0 ? (
    <p class="verdict good">Every hard rule is kept</p>
  ) : (
    <p class="verdict bad">
      {broken.length} broken {broken.length === 1 ? 'rule' : 'rules'}
    </p>
  );
}

const GROUPS: [ReasonKind, string][] = [
  ['work', 'What has to be covered'],
  ['person', 'What limits people'],
  ['rule', 'Rules for everyone'],
  ['lock', 'Locked cells'],
];

function ConflictReport({ conflict }: { conflict: Conflict }) {
  return (
    <>
      <h2 id="clash-title">No rota can keep every rule</h2>
      <p class="lead">{conflict.headline}</p>
      <ul class="notes">
        {conflict.notes.map((n) => (
          <li key={n}>{n}</li>
        ))}
      </ul>
      <p>
        {conflict.minimal
          ? 'These rules cannot all hold together. Each one is needed for the clash: relax any one of them and this clash is gone. Another clash may then show up.'
          : 'These rules cannot all hold together. The list may be longer than it has to be.'}
      </p>
      <div class="reasons">
        {GROUPS.map(([kind, title]) => {
          const list = conflict.reasons.filter((r) => r.kind === kind);
          if (list.length === 0) return null;
          const items = (from: number, to?: number) => (
            <ul>
              {list.slice(from, to).map((r) => (
                <li key={r.id}>{r.text}</li>
              ))}
            </ul>
          );
          return (
            <div key={kind}>
              <h3>
                {title} ({list.length})
              </h3>
              {items(0, 8)}
              {list.length > 8 && (
                <details>
                  <summary>Show {list.length - 8} more</summary>
                  {items(8)}
                </details>
              )}
            </div>
          );
        })}
      </div>
    </>
  );
}

function Requests({ plan }: { plan: Plan }) {
  const list = useMemo(() => refused(plan), [plan]);
  return (
    <section aria-labelledby="requests-title">
      <h2 id="requests-title">Requests not met</h2>
      {list.length === 0 ? (
        <p>Every request in these weeks was met.</p>
      ) : (
        <>
          <p>
            Open a line to see which trades were tried, who could trade, and what stops the others.
          </p>
          <div class="refusals">
            {list.map((r) => (
              <Refusal key={`${r.person.id}${JSON.stringify(r.request)}`} plan={plan} item={r} />
            ))}
          </div>
        </>
      )}
    </section>
  );
}

function Refusal({ plan, item }: { plan: Plan; item: Refused }) {
  const [open, setOpen] = useState(false);
  const why = useMemo(() => (open ? whyRefused(plan, item) : null), [open, plan, item]);
  return (
    <details
      onToggle={(e) => {
        setOpen(e.currentTarget.open);
      }}
    >
      <summary>
        <strong>{item.person.name}</strong> {item.what}
      </summary>
      {why && (
        <>
          <p>{why.tried}</p>
          <ul>
            {why.blocked.map((b) => (
              <li key={b.why}>
                {b.names.length} {b.why}: {b.names.join(', ')}
              </li>
            ))}
            {why.possible.map((p) => (
              <li key={p.name}>
                {p.name === item.person.name
                  ? 'No trade is needed: the change breaks no rule on its own.'
                  : `${p.name} could trade without breaking a rule${p.losesRequest ? ', but would then lose a request of their own' : ''}.`}{' '}
                The rota would get{' '}
                {p.change > 1e-6
                  ? 'less fair'
                  : p.change < -1e-6
                    ? 'fairer'
                    : 'neither fairer nor less fair'}{' '}
                (score {p.change >= 0 ? '+' : '−'}
                {Math.abs(p.change).toFixed(1)}).
              </li>
            ))}
          </ul>
        </>
      )}
    </details>
  );
}
