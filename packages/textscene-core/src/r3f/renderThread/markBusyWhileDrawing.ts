import type { RenderThread } from './renderThread.js';

/** Marks the canvas busy until the worker draws the page's last change, so a reader of its pixels waits. */
export function markBusyWhileDrawing(
  canvas: HTMLCanvasElement,
  thread: Pick<RenderThread, 'status' | 'isDrawn'>
): () => void {
  const mark = () => canvas.setAttribute('aria-busy', String(!thread.isDrawn()));
  mark();
  return thread.status.subscribe(mark);
}
