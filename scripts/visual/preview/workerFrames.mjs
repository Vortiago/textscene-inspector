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
 * Counts each frame a render worker asks the page for, from the next document on.
 *
 * @canonical A count of the frames a render worker asks the page for
 */
export async function installWorkerFrameCount(context) {
  const args = [COUNTER, WORKER_FRAME_ASK, OPENING].map((key) => JSON.stringify(key));
  await context.addInitScript({ content: `(${countWorkerFrames})(${args.join(',')}, ${WorkerOpening});` });
}

function countWorkerFrames(counter, ask, opening, Opening) {
  window[counter] = 0;
  const fixture = new URLSearchParams(window.location.search).get('fixture');
  window.Worker = class extends window.Worker {
    #stage;
    #hasScene = false;

    constructor(...args) {
      super(...args);
      this.addEventListener('message', ({ data }) => {
        if (data?.name === ask) window[counter] += 1;
        if (data?.kind === 'event' && data.name === 'status')
          this.#stage?.report(data.payload, performance.now());
      });
    }

    postMessage(message, ...rest) {
      if (fixture && message?.kind === 'event') {
        if (message.name === 'mount' && Number.isInteger(message.payload?.view)) {
          this.#stage = new Opening(fixture, message.payload.view);
          window[opening] = this.#stage;
        } else if (message.name === 'scene') {
          // A scene switch can reuse the stage. A late report must not extend its wait.
          if (this.#hasScene && window[opening] === this.#stage) window[opening] = null;
          this.#hasScene = true;
        } else if (message.name === 'dispose' && window[opening] === this.#stage) {
          window[opening] = null;
        }
      }
      return super.postMessage(message, ...rest);
    }
  };
}

/** Only a first load can earn more time, and only for work that has actually finished. */
export class WorkerOpening {
  programs = 0;
  hadWork = false;
  finishedWork = false;
  lastProgress = null;

  constructor(fixture, view) {
    this.fixture = fixture;
    this.view = view;
  }

  report({ view, status }, now) {
    if (view !== this.view) return;
    if (!status.loading) {
      this.lastProgress = null;
      return;
    }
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
  }

  idleMs(fixture, now) {
    if (this.fixture !== fixture || this.lastProgress === null) return null;
    return now - this.lastProgress;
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
