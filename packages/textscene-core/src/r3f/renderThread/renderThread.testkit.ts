import type { RenderWorkerHandle } from './renderThread';

export type FakeRenderWorker = RenderWorkerHandle & {
  posted: unknown[];
  isTerminated: boolean;
  /** Delivers `data` to the page as a message from the worker. */
  emit(data: unknown): void;
};

/** A worker that records what the page posts and answers nothing. */
export function fakeRenderWorker(): FakeRenderWorker {
  const listeners: ((event: MessageEvent) => void)[] = [];
  const worker: FakeRenderWorker = {
    posted: [],
    isTerminated: false,
    emit: (data) => listeners.forEach((listener) => listener({ data } as MessageEvent)),
    postMessage: (message) => worker.posted.push(message),
    addEventListener: (type: string, listener: (event: never) => void) => {
      if (type === 'message') listeners.push(listener as (event: MessageEvent) => void);
    },
    removeEventListener: () => {},
    terminate: () => {
      worker.isTerminated = true;
    },
  };
  return worker;
}
