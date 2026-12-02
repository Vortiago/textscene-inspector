import { windowForCanvas } from '../preview/appContract.mjs';
import { createCaptureContext } from '../preview/captureContext.mjs';
import { openScene, settleCanvas } from '../preview/capture.mjs';
import { applySceneWrites } from '../sceneWrites.mjs';
import { showDisplayOverlay } from '../preview/viewportProbes.mjs';

/** Out past the opening view and back past it, so the frames between draw views on both sides. */
const DRAG_PATH = [
  { dx: 240, dy: 80 },
  { dx: -360, dy: -40 },
];
const MOVES_PER_LEG = 8;
/** In past the opening zoom, then out past it. */
const WHEEL_NOTCHES = [-3, 5];
/** `WHEEL_NOTCH_PIXELS` in pointerGesture.ts. */
const WHEEL_NOTCH_PIXELS = 100;

/** How each editor moves its view, and the control that puts it back where a fresh view puts it. */
const NAVIGATIONS = {
  '3d': { name: 'orbit', navigate: orbit, resetView: resetCamera },
  '2d': { name: 'pan and zoom', navigate: panAndZoom, resetView: fit },
};

/** No frame on open: a fit would leave the view the reset returns to, and fit again on a resize. */
export async function openLiveView(
  browser,
  baseUrl,
  { fixture, hostCalls = [], mode, showCollisions = false },
  canvas
) {
  const navigation = NAVIGATIONS[mode];
  if (!navigation) throw new Error(`expected a scene in 2d or 3d, got ${mode}`);
  const context = await createCaptureContext(browser, {
    frameOnOpen: false,
    canvas2D: mode === '2d',
    viewport: windowForCanvas(canvas),
  });
  const page = await context.newPage();
  // A 2D context sizes its window for the project frame: these checks size the canvas instead.
  await page.setViewportSize(windowForCanvas(canvas));
  const { target, reason } = await openScene(page, baseUrl, fixture);
  if (!target) throw new Error(`open ${fixture}: ${reason}`);
  await applySceneWrites(page, hostCalls);
  const collisionsReason = showCollisions ? await showDisplayOverlay(page, 'Collisions') : null;
  if (collisionsReason) throw new Error(collisionsReason);
  return {
    navigation: navigation.name,
    capture: () => settled(page, target),
    navigate: () => navigation.navigate(page, target),
    resetView: () => navigation.resetView(page),
    resize: (size) => page.setViewportSize(windowForCanvas(size)),
    close: () => context.close(),
  };
}

/** Fresh views of `scene`, each in a context of its own: at a canvas size, or after the view's reset. */
export function freshViews(browser, baseUrl, scene, canvas) {
  const captureFresh = async (size, reset) => {
    const view = await openLiveView(browser, baseUrl, scene, size);
    try {
      if (!reset) return await view.capture();
      // A page still loading can hold its main thread past an event's timeout under SwiftShader.
      await view.capture();
      await view.resetView();
      return await view.capture();
    } finally {
      await view.close();
    }
  };
  return { at: (size) => captureFresh(size, false), afterReset: () => captureFresh(canvas, true) };
}

async function settled(page, target) {
  const { buffer, reason } = await settleCanvas(page, target);
  if (!buffer) throw new Error(reason);
  return buffer;
}

async function orbit(page, target) {
  await drag(page, target, 'middle');
}

/** The 2D stage pans on a left drag and zooms on the wheel about the cursor. */
async function panAndZoom(page, target) {
  await drag(page, target, 'left');
  const centre = await centreOf(target);
  await page.mouse.move(centre.x, centre.y);
  for (const notches of WHEEL_NOTCHES) {
    for (let i = 0; i < Math.abs(notches); i++)
      await page.mouse.wheel(0, Math.sign(notches) * WHEEL_NOTCH_PIXELS);
  }
  await drag(page, target, 'left');
  await page.mouse.move(0, 0);
}

async function drag(page, target, button) {
  let { x, y } = await centreOf(target);
  await page.mouse.move(x, y);
  await page.mouse.down({ button });
  for (const { dx, dy } of DRAG_PATH) {
    x += dx;
    y += dy;
    await page.mouse.move(x, y, { steps: MOVES_PER_LEG });
  }
  await page.mouse.up({ button });
  await page.mouse.move(0, 0);
}

async function centreOf(target) {
  const box = await target.boundingBox();
  if (!box) throw new Error('expected the canvas on the page to move the view over, found it detached');
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}

async function resetCamera(page) {
  await clickHidden(page.locator('[data-testid="reset-camera-button"]'));
}

async function fit(page) {
  await clickHidden(page.locator('[data-testid="canvas-2d-zoom"] button', { hasText: 'Fit' }));
}

/** `dispatchEvent`, not `click()`: the capture context hides the chrome, and Playwright refuses it. */
async function clickHidden(button) {
  await button.waitFor({ state: 'attached', timeout: 10000 });
  await button.dispatchEvent('click');
}
