import type { RenderThread } from './renderThread.js';

/** Marks the canvas busy until its picture is final, so a reader of its pixels waits. */
export function markBusyWhileDrawing(
  canvas: HTMLCanvasElement,
  thread: Pick<RenderThread, 'status' | 'isPictureFinal'>
): () => void {
  const mark = () => canvas.setAttribute('aria-busy', String(!thread.isPictureFinal()));
  mark();
  return thread.status.subscribe(mark);
}
