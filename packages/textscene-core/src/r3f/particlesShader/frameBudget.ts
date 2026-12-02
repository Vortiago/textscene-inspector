/** Main-thread time the settles take in one frame: half a frame at 60 Hz. */
const FRAME_BUDGET_MS = 8;

/** Written only by the frame callback of `nextFrame`. */
let frameStart = -Infinity;
/** Cleared by the frame callback that resolves it. */
let pendingFrame: Promise<void> | null = null;

/** Runs `work` in a frame with budget left, a budget every settle shares so emitters take turns. */
export async function inFrameTurn<T>(work: () => T): Promise<T> {
  while (performance.now() - frameStart >= FRAME_BUDGET_MS) await nextFrame();
  // The check and the work share one microtask: a turn checked in one and spent in a later one is shared.
  return work();
}

function nextFrame(): Promise<void> {
  pendingFrame ??= new Promise((resolve) =>
    requestAnimationFrame(() => {
      frameStart = performance.now();
      pendingFrame = null;
      resolve();
    })
  );
  return pendingFrame;
}
