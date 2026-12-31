import { WORKER_FRAME_ASK } from './appContract.mjs';

/* global window */
/** Written by the init script on each ask, read by `workerFrameGate`. */
const COUNTER = '__textsceneWorkerFrames';
export const OPENING = '__textsceneWorkerOpening';

/** Two asks: the frame drawing at the mark may end after it, so the second is wholly after. */
const FRAMES_AFTER_MARK = 2;
/** Longer than one software frame on CI (2.8 s), so a worker that asks nothing in it is idle. */
const FRAME_WAIT_MS = 3000;
const POLL_MS = 50;

/**
 * Monitors frame requests and the first scene opening in each document.
 * @canonical Monitor worker frame requests and loading progress
 */
export async function observeWorkerFrames(context) {
  const args = [COUNTER, WORKER_FRAME_ASK, OPENING].map((key) => JSON.stringify(key));
  await context.addInitScript({ content: `(${observeWorkers})(${args.join(',')}, ${WorkerOpening});` });
}

function observeWorkers(counter, ask, opening, Opening) {
  window[counter] = 0;
  const fixture = new URLSearchParams(window.location.search).get('fixture');
  window.Worker = class extends window.Worker {
    constructor(...args) {
      super(...args);
      this.addEventListener('message', ({ data }) => {
        if (data?.name === ask) window[counter] += 1;
      });
      if (fixture)
        new Opening(fixture).observe(this, (stage) => {
          window[opening] = stage;
        });
    }
  };
}

/** A worker can receive the empty scene and its null text before the requested file arrives. */
export class WorkerOpening {
  view = null;
  hasSource = false;
  closed = false;
  programs = 0;
  hadWork = false;
  finishedWork = false;
  hasSettled = false;
  lastProgress = null;
  fewestFrames = null;
  lastFrameProgress = null;

  constructor(fixture) {
    this.fixture = fixture;
  }

  observe(port, onMount) {
    const send = port.postMessage.bind(port);
    port.postMessage = (message, ...rest) => {
      if (message?.kind === 'event') this.sent(message, onMount);
      return send(message, ...rest);
    };
    port.addEventListener('message', ({ data }) => {
      if (data?.kind === 'event' && data.name === 'status') this.report(data.payload, performance.now());
    });
  }

  sent({ name, payload }, onMount) {
    if (this.closed) return;
    const isSource = name === 'command' && payload?.kind === 'source';
    if (name === 'dispose' || (this.hasSource && (name === 'scene' || isSource))) {
      this.closed = true;
      this.lastProgress = null;
    } else if (isSource) {
      this.hasSource = typeof payload.source === 'string';
    } else if (name === 'mount' && Number.isInteger(payload?.view)) {
      this.view = payload.view;
      this.programs = 0;
      this.hadWork = false;
      this.finishedWork = false;
      this.hasSettled = false;
      this.lastProgress = null;
      this.fewestFrames = null;
      this.lastFrameProgress = null;
      onMount(this);
    }
  }

  report({ view, status }, now) {
    if (this.closed || !this.hasSource || view !== this.view || this.hasSettled) return;
    if (!status.loading) {
      // The first settled report can precede the frame that clears the canvas's busy state.
      const sawProgress = this.finishedWork || this.programs > 0 || this.lastFrameProgress !== null;
      this.hasSettled = sawProgress && Boolean(status.settled);
      this.lastProgress = this.hasSettled ? now : null;
      return;
    }
    // Only a new high or low counts. A repeated frame or a queue that fills again cannot renew the wait.
    const { resources, textures, modules, fonts } = status.pending;
    const pending = resources + textures + modules + fonts;
    if (pending > 0) this.hadWork = true;
    if (this.hadWork && !this.finishedWork && pending === 0) {
      this.finishedWork = true;
      this.lastProgress = now;
    }
    const programs = status.frame?.programs ?? 0;
    if (programs > this.programs) {
      this.programs = programs;
      this.lastProgress = now;
    }
    const frames = status.loading.framesToConverge;
    if (pending || !Number.isSafeInteger(frames) || frames <= 0) return;
    if (this.fewestFrames !== null) {
      if (frames >= this.fewestFrames) return;
      this.lastFrameProgress = now;
      this.lastProgress = now;
    }
    this.fewestFrames = frames;
  }

  idleMs(fixture, now) {
    if (this.fixture !== fixture || this.lastProgress === null) return null;
    return now - this.lastProgress;
  }

  progress(fixture, now) {
    const idleMs = this.idleMs(fixture, now);
    return {
      idleMs,
      frameIdleMs: idleMs === null || this.lastFrameProgress === null ? null : now - this.lastFrameProgress,
      fewestFrames: this.fewestFrames,
      programs: this.programs,
      finishedWork: this.finishedWork,
      hasSettled: this.hasSettled,
    };
  }
}

const browserClock = {
  now: () => Date.now(),
  sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
};

/** The frames the worker has asked for, 0 on a page with no render worker. */
export const askedFrames = (page) => page.evaluate((counter) => window[counter] ?? 0, COUNTER);

/** The count once the worker asks two frames after `mark`, or what it reached in one wait. */
async function framesAfter(page, mark, clock) {
  const deadline = clock.now() + FRAME_WAIT_MS;
  let count = mark;
  while (count < mark + FRAMES_AFTER_MARK && clock.now() < deadline) {
    await clock.sleep(POLL_MS);
    count = await askedFrames(page);
  }
  return count;
}

// A screenshot waits for no worker frame, so two shots of one slow frame would read as settled.
/** Holds a shot until the worker draws after the last one; no wait on a page or for an idle worker. */
export function workerFrameGate(page, clock = browserClock) {
  let atShot = 0;
  let isIdle = false;
  return {
    async markShot() {
      atShot = await askedFrames(page);
    },
    async awaitFrames() {
      if (isIdle || atShot === 0) return;
      isIdle = (await framesAfter(page, atShot, clock)) === atShot;
    },
  };
}

/** Waits until the worker has drawn after an input, so its answer, such as a pick, reached the page. */
export async function awaitWorkerAnswer(page, clock = browserClock) {
  const mark = await askedFrames(page);
  if (mark > 0) await framesAfter(page, mark, clock);
}
