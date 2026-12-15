import type { RenderWorkerHandle } from '@textscene/renderer';
import RENDER_WORKER_URL from 'virtual:render-worker-url';

/** `?renderThread=page` draws on the page's thread, so a measurement or a test compares the two. */
export const RENDER_THREAD_PARAM = 'renderThread';

export type RenderWorkerStart = () => RenderWorkerHandle;

/**
 * Starts the first render worker now, so it loads its chunks while the page loads its own, and
 * returns the factory that hands it to the first view. Null where the page draws the view itself.
 */
export function startRenderWorker(search: string): RenderWorkerStart | null {
  if (new URLSearchParams(search).get(RENDER_THREAD_PARAM) === 'page') return null;
  if (typeof Worker === 'undefined' || !('transferControlToOffscreen' in HTMLCanvasElement.prototype))
    return null;
  const newWorker = () => new Worker(RENDER_WORKER_URL, { type: 'module' });
  let started: Worker | null = newWorker();
  return () => {
    const worker = started ?? newWorker();
    started = null;
    return worker;
  };
}
