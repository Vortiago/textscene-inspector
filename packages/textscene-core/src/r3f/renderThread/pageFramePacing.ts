export interface AnimationFrames {
  requestAnimationFrame(callback: FrameRequestCallback): number;
  cancelAnimationFrame(id: number): void;
}

export interface PacedFrames extends AnimationFrames {
  /** The page drew a frame, so the worker may draw its next one. */
  pageFrame(): void;
}

/** One worker frame a page frame: a worker's own frames follow neither the display's rate nor idle pages. */
export function pacePageFrames(worker: AnimationFrames, askForFrame: () => void): PacedFrames {
  let waiting = new Map<number, FrameRequestCallback>();
  /** Swapped with `waiting` each run, so a frame allocates no map. */
  let spare = new Map<number, FrameRequestCallback>();
  /** The callbacks of the frame that runs now: a cancel skips one of them, as the browser's does. */
  let running: Map<number, FrameRequestCallback> | null = null;
  let lastId = 0;
  let hasPageFrame = false;
  let isAsking = false;
  let scheduled: number | null = null;

  function schedule(): void {
    if (waiting.size === 0) return;
    if (hasPageFrame && scheduled === null) {
      hasPageFrame = false;
      scheduled = worker.requestAnimationFrame(run);
    }
    // R3F queues its next frame before drawing and can still cancel it before returning.
    if (!hasPageFrame && !isAsking && running === null) {
      isAsking = true;
      askForFrame();
    }
  }

  function run(time: number): void {
    scheduled = null;
    const due = waiting;
    waiting = spare;
    running = due;
    try {
      for (const callback of due.values()) callback(time);
    } finally {
      running = null;
      // Even after a throw: a `spare` left as `waiting` makes the next run iterate the map it fills.
      due.clear();
      spare = due;
      if (waiting.size === 0) hasPageFrame = false;
      else schedule();
    }
  }

  return {
    requestAnimationFrame(callback) {
      waiting.set(++lastId, callback);
      schedule();
      return lastId;
    },
    cancelAnimationFrame(id) {
      running?.delete(id);
      if (!waiting.delete(id) || waiting.size > 0) return;
      hasPageFrame = false;
      if (scheduled !== null) worker.cancelAnimationFrame(scheduled);
      scheduled = null;
    },
    pageFrame() {
      isAsking = false;
      if (waiting.size === 0) return;
      hasPageFrame = true;
      schedule();
    },
  };
}

export interface PageFrames {
  /** The worker waits on a frame: the page sends its next one. */
  ask(): void;
  stop(): void;
}

/** One page frame answers every ask made before it. */
export function servePageFrames(page: AnimationFrames, sendFrame: () => void): PageFrames {
  let requested: number | null = null;
  const answer = () => {
    requested = null;
    sendFrame();
  };
  return {
    ask() {
      requested ??= page.requestAnimationFrame(answer);
    },
    stop() {
      if (requested !== null) page.cancelAnimationFrame(requested);
      requested = null;
    },
  };
}
