/* global document */

import { windowForCanvas } from '../preview/appContract.mjs';
import { createCaptureContext } from '../preview/captureContext.mjs';
import { openScene, settleCanvas } from '../preview/capture.mjs';
import { applySceneWrites } from '../sceneWrites.mjs';

/** Out past the opening pose and back past it, so the frames between draw poses on both sides. */
const ORBIT_PATH = [
  { dx: 240, dy: 80 },
  { dx: -360, dy: -40 },
];
const ORBIT_MOVES_PER_LEG = 8;

/** No frame on open: a fit would leave the pose Reset Camera returns to, and fit again on a resize. */
export async function openLiveView(browser, baseUrl, { fixture, hostCalls = [] }, canvas) {
  const context = await createCaptureContext(browser, {
    frameOnOpen: false,
    viewport: windowForCanvas(canvas),
  });
  const page = await context.newPage();
  const { target, reason } = await openScene(page, baseUrl, fixture);
  if (!target) throw new Error(`open ${fixture}: ${reason}`);
  await applySceneWrites(page, hostCalls);
  return {
    capture: () => settled(page, target),
    orbit: () => orbit(page, target),
    resetCamera: () => resetCamera(page),
    resize: (size) => page.setViewportSize(windowForCanvas(size)),
    close: () => context.close(),
  };
}

export async function captureFresh(browser, baseUrl, scene, canvas) {
  const view = await openLiveView(browser, baseUrl, scene, canvas);
  try {
    return await view.capture();
  } finally {
    await view.close();
  }
}

async function settled(page, target) {
  const { buffer, reason } = await settleCanvas(page, target);
  if (!buffer) throw new Error(reason);
  return buffer;
}

async function orbit(page, target) {
  const box = await target.boundingBox();
  if (!box) throw new Error('expected the canvas on the page to orbit over, found it detached');
  let x = box.x + box.width / 2;
  let y = box.y + box.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down({ button: 'middle' });
  for (const { dx, dy } of ORBIT_PATH) {
    x += dx;
    y += dy;
    await page.mouse.move(x, y, { steps: ORBIT_MOVES_PER_LEG });
  }
  await page.mouse.up({ button: 'middle' });
  await page.mouse.move(0, 0);
  // The press focuses the canvas, and its focus ring would be in the compared frame.
  await page.evaluate(() => document.activeElement?.blur());
}

/** `dispatchEvent`, not `click()`: the capture context hides the toolbar, and Playwright refuses it. */
async function resetCamera(page) {
  const button = page.locator('[data-testid="reset-camera-button"]');
  await button.waitFor({ state: 'attached', timeout: 10000 });
  await button.dispatchEvent('click');
}
