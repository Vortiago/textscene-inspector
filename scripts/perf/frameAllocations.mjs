import { recordPreview } from './recordPreview.mjs';
import { cameraGesture, startCameraGesture } from './cameraGestures.mjs';
import { allocationReport } from './heapProfile.mjs';
import { STEADY_FRAMES } from './steadyWork.mjs';

// About 30 samples a frame on a scene that allocates 60 KiB a frame.
const SAMPLING_INTERVAL_BYTES = 2048;

// The counter runs through both DevTools calls, including time spent on the protocol round trips.
function frameClock() {
  let frames = 0;
  let target;
  let reached;
  function tick() {
    frames++;
    if (frames === target) reached();
    handle = globalThis.requestAnimationFrame(tick);
  }
  let handle = globalThis.requestAnimationFrame(tick);
  return {
    count: () => frames,
    wait: (steps) =>
      new Promise((done, reject) => {
        const start = frames;
        target = start + steps;
        // Playwright waits indefinitely for an evaluation, even if the page stops painting.
        let last = start;
        const watchdog = globalThis.setInterval(() => {
          if (last !== frames) {
            last = frames;
            return;
          }
          globalThis.clearInterval(watchdog);
          reject(new Error(`Preview stalled after ${frames - start} of ${steps} animation frames`));
        }, 30_000);
        reached = () => {
          globalThis.clearInterval(watchdog);
          done(frames);
        };
      }),
    stop: () => globalThis.cancelAnimationFrame(handle),
  };
}

async function sample(context, page, requested) {
  const session = await context.newCDPSession(page);
  try {
    const clock = await page.evaluateHandle(frameClock);
    try {
      const before = await clock.evaluate((counter, n) => counter.wait(n), STEADY_FRAMES);
      await session.send('HeapProfiler.startSampling', {
        samplingInterval: SAMPLING_INTERVAL_BYTES,
        includeObjectsCollectedByMajorGC: true,
        includeObjectsCollectedByMinorGC: true,
      });
      const start = await clock.evaluate((counter) => counter.count());
      const end = await clock.evaluate((counter, n) => counter.wait(n), requested);
      const { profile } = await session.send('HeapProfiler.stopSampling');
      const after = await clock.evaluate((counter) => counter.count());
      // Only ticks strictly inside the commands are certain. Report how many others could contribute.
      return { profile, frames: end - start, boundaryFrames: start - before + (after - end) };
    } finally {
      await clock.evaluate((counter) => counter.stop());
      await clock.dispose();
    }
  } finally {
    await session.detach();
  }
}

export async function recordAllocations(browser, baseUrl, { fixture, frames: requestedFrames, gesture }) {
  const options = { fixture, label: 'frame allocations' };
  return recordPreview(browser, baseUrl, options, async ({ context, page }) => {
    if (gesture !== undefined) {
      const reason = await startCameraGesture(page, gesture);
      if (reason) throw new Error(reason);
    }
    const { profile, frames, boundaryFrames } = await sample(context, page, requestedFrames);
    return {
      ...(gesture === undefined ? {} : { gesture: { name: gesture, ...cameraGesture(gesture) } }),
      warmup: STEADY_FRAMES,
      requestedFrames,
      frames,
      boundaryFrames,
      samplingIntervalBytes: SAMPLING_INTERVAL_BYTES,
      ...(await allocationReport(profile, frames, page.url())),
    };
  });
}
