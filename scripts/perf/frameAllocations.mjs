import { createHash } from 'node:crypto';
import { openFixture, shootCanvas } from '../e2e/openFixture.mjs';
import { readRasteriser } from '../showcase/browser.mjs';
import { errorReport, loggedErrors } from '../visual/previewServer.mjs';
import { allocationReport } from './heapProfile.mjs';
import { STEADY_FRAMES } from './steadyWork.mjs';

// About 30 samples a frame on a scene that allocates 60 KiB a frame.
const SAMPLING_INTERVAL_BYTES = 2048;

function waitFrames(remaining) {
  return new Promise((resolve) => {
    const tick = () => {
      if (--remaining === 0) resolve();
      else globalThis.requestAnimationFrame(tick);
    };
    globalThis.requestAnimationFrame(tick);
  });
}

async function sample(context, page, frames) {
  const session = await context.newCDPSession(page);
  try {
    await session.send('HeapProfiler.startSampling', {
      samplingInterval: SAMPLING_INTERVAL_BYTES,
      includeObjectsCollectedByMajorGC: true,
      includeObjectsCollectedByMinorGC: true,
    });
    await page.evaluate(waitFrames, frames);
    const { profile } = await session.send('HeapProfiler.stopSampling');
    return profile;
  } finally {
    await session.detach();
  }
}

export async function recordAllocations(browser, baseUrl, { fixture, frames }) {
  const device = await readRasteriser(browser);
  const label = 'frame allocations';
  const { context, page, diagnostics, canvas } = await openFixture(browser, baseUrl, { fixture, label });
  try {
    const opening = await shootCanvas(page, label);
    const size = await canvas.evaluate(({ width, height }) => ({ width, height }));
    await page.evaluate(waitFrames, STEADY_FRAMES);
    const profile = await sample(context, page, frames);
    if (loggedErrors(diagnostics).length) throw new Error(errorReport(diagnostics));
    return {
      fixture,
      browser: browser.version(),
      device,
      viewport: page.viewportSize(),
      canvas: size,
      sha256: createHash('sha256').update(opening).digest('hex'),
      warmup: STEADY_FRAMES,
      frames,
      samplingIntervalBytes: SAMPLING_INTERVAL_BYTES,
      ...(await allocationReport(profile, frames, page.url())),
    };
  } finally {
    await context.close();
  }
}
