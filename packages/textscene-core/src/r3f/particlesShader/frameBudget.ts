/** Main-thread time the settles take in one frame: half a frame at 60 Hz. */
const FRAME_BUDGET_MS = 8;

/** GPU invocations the settles queue in one frame: the fragments of a 1080p screen, drawn each frame. */
const FRAME_INVOCATIONS = 1920 * 1080;

/** Cleared by `nextFrame`'s callback, set by the frame's first turn: a draw run between spends no budget. */
let frameStart: number | null = -Infinity;
/** Cleared by the frame callback of `nextFrame`, and grown by each turn of that frame. */
let frameInvocations = 0;
/** Cleared by the frame callback that resolves it. */
let pendingFrame: Promise<void> | null = null;

/** Runs `work`, which queues `invocations` on the GPU, in a frame with budget left for both. */
export async function inFrameTurn<T>(work: () => T, invocations: number): Promise<T> {
  while (!hasRoomFor(invocations)) await nextFrame();
  // The check and the work share one microtask: a turn checked in one and spent in a later one is shared.
  frameInvocations += invocations;
  return work();
}

/** A frame always holds one turn, so a step larger than the GPU share still runs. */
function hasRoomFor(invocations: number): boolean {
  frameStart ??= performance.now();
  if (performance.now() - frameStart >= FRAME_BUDGET_MS) return false;
  return frameInvocations === 0 || frameInvocations + invocations <= FRAME_INVOCATIONS;
}

function nextFrame(): Promise<void> {
  pendingFrame ??= new Promise((resolve) =>
    requestAnimationFrame(() => {
      frameStart = null;
      frameInvocations = 0;
      pendingFrame = null;
      resolve();
    })
  );
  return pendingFrame;
}
