import { PERFORMANCE_TESTIDS, SHOW_PERFORMANCE_STORAGE_KEY } from '../visual/preview/appContract.mjs';
import { openFixture } from './openFixture.mjs';

/** Slower than any GPU the gate meets draws the box, so a worker on its own clock beats it. */
export const PAGE_FRAME_MS = 250;
/** The panel averages over recent frames, so the first slow frames need this long to fill it. */
const PANEL_FILL_MS = 6_000;

/* global window */
// `window` exists only in the browser that runs the init script.

/** Holds each of the page's animation frames back, as a display at a few hertz would. */
export function slowPageFrames(frameMs) {
  const ownFrame = window.requestAnimationFrame.bind(window);
  window.requestAnimationFrame = (callback) => {
    setTimeout(() => ownFrame(callback), frameMs);
    return 0;
  };
}

/** The render worker's frame interval, from the Performance panel, while the page draws slowly. */
export async function runFramePacingScenario(browser, baseUrl, fixture) {
  const { context, page } = await openFixture(browser, baseUrl, {
    fixture,
    label: 'frame pacing',
    initScripts: [
      [([key]) => window.localStorage.setItem(key, 'true'), [SHOW_PERFORMANCE_STORAGE_KEY]],
      [slowPageFrames, PAGE_FRAME_MS],
    ],
  });
  try {
    await page.waitForTimeout(PANEL_FILL_MS);
    const text = await page.getByTestId(PERFORMANCE_TESTIDS.frameMs).textContent();
    return { workerFrameMs: Number.parseFloat(text ?? '') };
  } finally {
    await context.close();
  }
}

export function checkFramePacing(gate, { workerFrameMs }) {
  // One frame in five may come early, as the worker's next frame after a page frame.
  gate.check(
    workerFrameMs >= PAGE_FRAME_MS * 0.8,
    `[frame pacing] the render worker drew a frame every ${workerFrameMs} ms, the page every ` +
      `${PAGE_FRAME_MS} ms: the worker must draw at most one frame per page frame`
  );
}
