import type { RenderWorkerHandle } from '@textscene/renderer';
import RENDER_WORKER_URL from 'virtual:render-worker-url';

/** `?renderThread=page` draws on the page's thread, so a measurement or a test compares the two. */
export const RENDER_THREAD_PARAM = 'renderThread';

/** The worker factory the view starts, or null where the page draws the view itself. */
export function renderWorkerFor(search: string): (() => RenderWorkerHandle) | null {
  if (new URLSearchParams(search).get(RENDER_THREAD_PARAM) === 'page') return null;
  if (typeof Worker === 'undefined' || !('transferControlToOffscreen' in HTMLCanvasElement.prototype))
    return null;
  return () => new Worker(RENDER_WORKER_URL, { type: 'module' });
}
