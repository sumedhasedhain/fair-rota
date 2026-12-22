import { useMemo, useRef, useState } from 'preact/hooks';
import { findBroken } from '../core/rules';
import { addDays, showRange } from '../core/time';
import { Files } from './Files';
import { People } from './People';
import { PrintSheet } from './PrintSheet';
import { RotaView } from './RotaView';
import { Setup } from './Setup';
import { useStore } from './store';

const TABS = [
  ['rota', 'Rota'],
  ['people', 'People'],
  ['setup', 'Shifts and rules'],
  ['files', 'Files'],
] as const;
export type Tab = (typeof TABS)[number][0];

export function App() {
  const store = useStore();
  const { plan } = store;
  const [tab, setTab] = useState<Tab>('rota');
  const tabs = useRef<HTMLDivElement>(null);
  const broken = useMemo(() => findBroken(plan), [plan]);
  const empty = Object.keys(plan.rota).length === 0;

  const onTabKey = (e: KeyboardEvent) => {
    const step = { ArrowRight: 1, ArrowLeft: -1 }[e.key];
    if (!step) return;
    e.preventDefault();
    const i = (TABS.findIndex(([id]) => id === tab) + step + TABS.length) % TABS.length;
    setTab(TABS[i]![0]);
    tabs.current?.querySelectorAll('button')[i]?.focus();
  };

  return (
    <>
      <div class="screen">
        <header class="top">
          <div class="heading">
            <h1>{plan.title}</h1>
            <p>
              {showRange(plan.start, addDays(plan.start, plan.weeks * 7 - 1))}{' '}
              {plan.start.slice(0, 4)}
              {plan.sample && <strong class="sample">Sample data, invented</strong>}
            </p>
          </div>
          <div class="tabs" role="tablist" aria-label="Sections" ref={tabs} onKeyDown={onTabKey}>
            {TABS.map(([id, label]) => (
              <button
                key={id}
                type="button"
                role="tab"
                id={`tab-${id}`}
                aria-selected={tab === id}
                aria-controls="panel"
                tabIndex={tab === id ? 0 : -1}
                onClick={() => {
                  setTab(id);
                }}
              >
                {label}
              </button>
            ))}
          </div>
        </header>
        <div class="messages">
          <div role="alert">
            {store.error && (
              <p class="message bad">
                <span>{store.error}</span>
                <button
                  type="button"
                  class="quiet"
                  onClick={() => {
                    store.setError(null);
                  }}
                >
                  Dismiss
                </button>
              </p>
            )}
          </div>
          <div role="status">
            {store.notice && !store.error && <p class="message">{store.notice}</p>}
          </div>
        </div>
        <main>
          <div id="panel" role="tabpanel" aria-labelledby={`tab-${tab}`}>
            {tab === 'rota' && <RotaView store={store} broken={broken} empty={empty} go={setTab} />}
            {tab === 'people' && <People store={store} />}
            {tab === 'setup' && <Setup store={store} />}
            {tab === 'files' && <Files store={store} broken={broken} empty={empty} />}
          </div>
        </main>
        <footer>
          Everything stays in this browser. The limits are the ones you type in: fair-rota does not
          know the law on working time, and this is not legal advice.
        </footer>
      </div>
      <PrintSheet plan={plan} broken={broken} />
    </>
  );
}
