import { WORKER_FRAME_ASK } from './appContract.mjs';

/* global window */
/** Written by the init script on each ask, read by `workerFrameGate`. */
const COUNTER = '__textsceneWorkerFrames';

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
  await context.addInitScript(
    ([counter, ask]) => {
      window[counter] = 0;
      // A listener of its own on each worker, so the app's listeners stay as it added and removes them.
      window.Worker = class extends window.Worker {
        constructor(...args) {
          super(...args);
          this.addEventListener('message', (event) => {
            if (event.data?.name === ask) window[counter] += 1;
          });
        }
      };
    },
    [COUNTER, WORKER_FRAME_ASK]
  );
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
