import { WORKER_FRAME_ASK } from './appContract.mjs';

/* global window */
/** Written by the init script on each ask, read by `workerFrameGate`. */
const COUNTER = '__textsceneWorkerFrames';

/** Two asks: the frame drawing at the last shot may end after it, so the second is wholly after. */
const FRAMES_BETWEEN_SHOTS = 2;
/** Longer than one software frame on CI (2.8 s), so a worker that asks nothing in it is idle. */
const FRAME_WAIT_MS = 3000;
const POLL_MS = 50;

/** Counts each frame a render worker asks the page for, from the next document on. */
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

// A screenshot waits for no worker frame, so two shots of one slow frame would read as settled.
/** Holds a shot until the worker draws after the last one; no wait on a page or for an idle worker. */
export function workerFrameGate(page, clock = browserClock) {
  const drawn = () => page.evaluate((counter) => window[counter] ?? 0, COUNTER);
  let atShot = 0;
  let isIdle = false;
  return {
    async markShot() {
      atShot = await drawn();
    },
    async awaitFrames() {
      if (isIdle || atShot === 0) return;
      const deadline = clock.now() + FRAME_WAIT_MS;
      let count = atShot;
      while (count < atShot + FRAMES_BETWEEN_SHOTS && clock.now() < deadline) {
        await clock.sleep(POLL_MS);
        count = await drawn();
      }
      isIdle = count === atShot;
    },
  };
}
