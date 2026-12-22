import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { InputError, parsePlan, parsePlanFile } from '../core/parse';
import { samplePlan } from '../core/sample';
import type { Outcome } from '../core/solve';
import type { Plan } from '../core/types';
import type { WorkerMessage } from '../worker';

const KEY = 'fair-rota';
const UNREADABLE = 'fair-rota-unreadable';

export interface Building {
  stage: 'search' | 'explain' | 'improve';
  done: number;
}

function load(): { plan: Plan; first: boolean; problem: string | null } {
  let saved: string | null = null;
  try {
    saved = localStorage.getItem(KEY);
    if (saved !== null) return { plan: parsePlanFile(saved), first: false, problem: null };
  } catch (error) {
    if (saved !== null) {
      try {
        localStorage.setItem(UNREADABLE, saved);
      } catch {
        // Storage is full or blocked. The message below still says what happened.
      }
      return {
        plan: samplePlan(),
        first: true,
        problem: `The rota saved in this browser could not be read, so the sample is shown. ${error instanceof Error ? error.message : ''} The old data is kept in browser storage under “${UNREADABLE}”.`,
      };
    }
  }
  return { plan: samplePlan(), first: true, problem: null };
}

export function useStore() {
  const initial = useMemo(load, []);
  const [plan, setPlan] = useState(initial.plan);
  const [past, setPast] = useState<Plan[]>([]);
  const [error, setError] = useState<string | null>(null);
  // Kept apart from other errors, so that building the sample does not wipe it away.
  const [lost, setLost] = useState(initial.problem);
  const [notice, setNotice] = useState<string | null>(null);
  const [outcome, setOutcome] = useState<Exclude<Outcome, { status: 'solved' }> | null>(null);
  const [building, setBuilding] = useState<Building | null>(null);
  const worker = useRef<Worker | null>(null);

  useEffect(() => {
    try {
      localStorage.setItem(KEY, JSON.stringify(plan));
    } catch {
      setError('This browser did not let the rota be saved. Use Files, Save a copy, to keep it.');
    }
  }, [plan]);

  const cancel = () => {
    worker.current?.terminate();
    worker.current = null;
    setBuilding(null);
  };

  /** The only way the plan changes: checked as a whole, or refused as a whole. */
  const replace = (
    next: unknown,
    said: string | null = null,
    warning: string | null = null,
  ): boolean => {
    try {
      const checked = parsePlan(next);
      cancel();
      setPast((p) => [...p.slice(-49), plan]);
      setPlan(checked);
      setOutcome(null);
      setError(warning);
      setNotice(said);
      return true;
    } catch (e) {
      if (!(e instanceof InputError)) throw e;
      setNotice(null);
      setError(`Not changed. ${e.message}`);
      return false;
    }
  };
  const change = (edit: (draft: Plan) => void, said: string | null = null) => {
    const draft = structuredClone(plan);
    edit(draft);
    return replace(draft, said);
  };
  const undo = () => {
    const last = past.at(-1);
    if (!last) return;
    cancel();
    setPlan(last);
    setPast(past.slice(0, -1));
    setOutcome(null);
    setError(null);
    setNotice('Undone.');
  };

  const build = (seed = plan.seed) => {
    cancel();
    setError(null);
    setNotice(null);
    setOutcome(null);
    setBuilding({ stage: 'search', done: 0 });
    const w = new Worker(new URL('../worker.ts', import.meta.url), { type: 'module' });
    worker.current = w;
    const input = { ...plan, seed };
    w.onmessage = ({ data }: MessageEvent<WorkerMessage>) => {
      if (worker.current !== w) return;
      if (data.type === 'progress') {
        setBuilding(data);
        return;
      }
      cancel();
      if (data.type === 'failed') {
        setError(`The rota was not built, and nothing was changed. ${data.message}`);
      } else if (data.outcome.status === 'solved') {
        replace({ ...input, rota: data.outcome.rota }, 'Rota built. Every hard rule is kept.');
      } else setOutcome(data.outcome);
    };
    w.onerror = () => {
      if (worker.current !== w) return;
      cancel();
      setError('The part that builds rotas could not start. Reload the page and try again.');
    };
    w.postMessage(input);
  };

  useEffect(() => {
    if (initial.first) build();
    return cancel;
  }, []);

  return {
    plan,
    change,
    replace,
    undo: past.length > 0 ? undo : null,
    build,
    cancel,
    building,
    outcome,
    error: error ?? lost,
    notice,
    setError: (message: string | null) => {
      if (message !== null) setNotice(null);
      setError(message);
      setLost(null);
    },
  };
}
export type Store = ReturnType<typeof useStore>;

export function download(name: string, type: string, content: string) {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => {
    URL.revokeObjectURL(url);
  }, 10_000);
}
