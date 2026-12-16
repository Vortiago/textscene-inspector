import type { GpuFence } from '../tiledUpload/gpuPacer.js';

/**
 * Passes once `gpu` passes and the page shows the frame: a software compositor reads it back 1.6 s later.
 * @param afterShownFrame runs a task on the canvas's next own frame, which waits until the page shows the last
 */
export function shownFence(gpu: GpuFence, afterShownFrame: ((task: () => void) => void) | null): GpuFence {
  let isShown = afterShownFrame === null;
  afterShownFrame?.(() => (isShown = true));
  return { isDone: () => isShown && gpu.isDone(), dispose: () => gpu.dispose() };
}
