import { solve, type Outcome } from './core/solve';
import type { Plan } from './core/types';

export type WorkerMessage =
  | { type: 'progress'; stage: 'search' | 'explain' | 'improve'; done: number }
  | { type: 'done'; outcome: Outcome }
  | { type: 'failed'; message: string };

const send = (message: WorkerMessage) => {
  self.postMessage(message);
};

self.onmessage = (event: MessageEvent<Plan>) => {
  try {
    const outcome = solve(event.data, (stage, done) => {
      send({ type: 'progress', stage, done });
    });
    send({ type: 'done', outcome });
  } catch (error) {
    send({ type: 'failed', message: error instanceof Error ? error.message : String(error) });
  }
};
