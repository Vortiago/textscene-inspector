import type { RenderWorkerHandle } from '@textscene/renderer';
import RENDER_WORKER_URL from 'virtual:render-worker-url';

/** `?renderThread=page` draws on the page's thread, so a measurement or a test compares the two. */
export const RENDER_THREAD_PARAM = 'renderThread';

export type RenderWorkerStart = () => RenderWorkerHandle;

/** Starts the first worker now, to load beside the page; null where the page draws the view. */
export function startRenderWorker(search: string): RenderWorkerStart | null {
  if (new URLSearchParams(search).get(RENDER_THREAD_PARAM) === 'page') return null;
  if (typeof Worker === 'undefined' || !('transferControlToOffscreen' in HTMLCanvasElement.prototype))
    return null;
  const newWorker = () => new Worker(RENDER_WORKER_URL, { type: 'module' });
  let early = startEarly(newWorker);
  return () => {
    const handed = early;
    early = null;
    if (!handed) return newWorker();
    if (!handed.hasFailed) return handed.worker;
    handed.worker.terminate();
    return newWorker();
  };
}

/** The view's own start reports a refusal and draws on the page, so the early start only gives up. */
function startEarly(newWorker: () => Worker): { worker: Worker; hasFailed: boolean } | null {
  try {
    const early = { worker: newWorker(), hasFailed: false };
    // An error before the view listens is lost, so the view gets a new worker whose error it hears.
    early.worker.addEventListener('error', () => (early.hasFailed = true), { once: true });
    return early;
  } catch {
    return null;
  }
}
