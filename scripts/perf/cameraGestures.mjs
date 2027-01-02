/* global document, window, requestAnimationFrame, PointerEvent, WheelEvent, KeyboardEvent */

import { CANVAS_2D_TESTIDS } from '../visual/previewServer.mjs';

/** Pixels of the pointer: it travels under a third of one in 180 s at 120 frames a second. */
const POINTER_DRIFT_STEP = 1 / 65536;
/** Wheel notches: a drift of 180 s at 120 frames a second moves a view's edge under a third of a pixel. */
const ZOOM_DRIFT_STEP = 1 / 4_194_304;

/** The pan of the light-edge guard (panLightEdge2DScenario.mjs): 12 steps of 6 px out, then 12 back. */
const CROSSING_STEP = 6;
const CROSSING_STEPS_EACH_WAY = 12;

/** The buttons and modifiers are those `resolveNavMode` reads, in godotEditorCursor.ts. */
export const CAMERA_GESTURES = {
  // One way: a worker draws once in several page frames, and there and back would leave its view unchanged.
  'pan-2d': { target: 'stage', step: POINTER_DRIFT_STEP, button: 0, moves: true, drifts: true },
  // A negative step: the first sweep moves right across the view edge, as the e2e guard's does.
  'pan-2d-cross': {
    target: 'stage',
    step: -CROSSING_STEP,
    stepsEachWay: CROSSING_STEPS_EACH_WAY,
    button: 0,
    moves: true,
  },
  'zoom-2d': { target: 'stage', step: ZOOM_DRIFT_STEP, wheels: true, drifts: true },
  'orbit-3d': { target: 'canvas', step: 1, button: 1, moves: true },
  // A one-pixel pan can stay in a single snapped shadow texel for the whole recording.
  'orbit-3d-sweep': { target: 'canvas', step: 4, stepsEachWay: 24, button: 1, moves: true },
  'pan-3d': { target: 'canvas', step: 1, button: 1, shiftKey: true, moves: true },
  'zoom-3d': { target: 'canvas', step: 1, wheels: true },
  // One flight key alone moves the view by the worker's frame time, so it holds two opposite ones.
  'freelook-3d': {
    target: 'canvas',
    step: POINTER_DRIFT_STEP,
    button: 2,
    moves: true,
    drifts: true,
    // S first: a worker frame between the two presses backs away, which adds no shadow draw in depth-fog.
    heldKeys: ['KeyS', 'KeyW'],
  },
};

/** @canonical Look up a named editor camera gesture for the browser performance drivers. */
export function cameraGesture(name) {
  if (!Object.hasOwn(CAMERA_GESTURES, name)) {
    throw new Error(`expected one of ${Object.keys(CAMERA_GESTURES).join(', ')}, got "${name}"`);
  }
  return CAMERA_GESTURES[name];
}

/** @canonical Start the editor gesture before warmup and record its motion for perf:compare. */
export async function recordCameraGesture(page, name) {
  if (name === undefined) return {};
  const reason = await startCameraGesture(page, name);
  if (reason) throw new Error(reason);
  return { gesture: { name, ...cameraGesture(name) } };
}

/** A step a frame, there and back unless it drifts, keeps windows steady. Null, or why it cannot start. */
export async function startCameraGesture(page, name) {
  const gesture = cameraGesture(name);
  const stage = `[data-testid="${CANVAS_2D_TESTIDS.stage}"]`;
  const selector = gesture.target === 'stage' ? stage : 'canvas';
  const isStarted = await page.evaluate(driveEachFrame, { gesture, selector, stage });
  return isStarted ? null : `expected ${selector} to drive ${name}, found none`;
}

/** Runs in the page. */
function driveEachFrame({ gesture, selector, stage }) {
  const target = document.querySelector(selector);
  if (!target) return false;
  if (gesture.target === 'canvas' && target.closest(stage)) return false;
  const { left, top, width, height } = target.getBoundingClientRect();
  const x = left + width / 2;
  const y = top + height / 2;
  const mouse = { bubbles: true, clientY: y, shiftKey: Boolean(gesture.shiftKey) };
  // The pointer's travel from where it went down: a pan reads the change of clientX.
  let travel = 0;
  const pointer = (type, dx) => {
    travel += dx;
    target.dispatchEvent(
      new PointerEvent(type, {
        ...mouse,
        clientX: x + travel,
        movementX: dx,
        button: gesture.button,
        buttons: 1 << [0, 2, 1][gesture.button],
        pointerId: 1,
        pointerType: 'mouse',
        isPrimary: true,
      })
    );
  };
  const pressKeys = (repeat) =>
    gesture.heldKeys?.forEach((code) =>
      window.dispatchEvent(new KeyboardEvent('keydown', { code, repeat, bubbles: true }))
    );
  if (gesture.button !== undefined) pointer('pointerdown', 0);
  // After the button: freelook hears no flight key until the right button holds it on.
  pressKeys(false);
  let frame = 0;
  const step = () => {
    frame += 1;
    const sweep = gesture.stepsEachWay ?? 1;
    const isOut = gesture.drifts || Math.floor((frame - 1) / sweep) % 2 === 0;
    const offset = isOut ? -gesture.step : gesture.step;
    if (gesture.moves) pointer('pointermove', offset);
    if (gesture.wheels) {
      target.dispatchEvent(
        new WheelEvent('wheel', { ...mouse, clientX: x, deltaY: 100 * offset, cancelable: true })
      );
    }
    // Freelook drops its keys when the window loses focus, and a held key's repeats bring them back.
    pressKeys(true);
    requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
  return true;
}

/** A notch of a mouse wheel, toward the screen: one zooms the 2D view in by a step. */
const WHEEL_NOTCH_IN = -100;

/** Zooms the 2D view in by `notches` wheel notches at its centre, one a frame. Null, or why it cannot. */
export async function zoomStageIn(page, notches) {
  const selector = `[data-testid="${CANVAS_2D_TESTIDS.stage}"]`;
  const isZoomed = await page.evaluate(wheelEachFrame, { selector, notches, deltaY: WHEEL_NOTCH_IN });
  return isZoomed ? null : `expected ${selector} to zoom in, found none`;
}

/** Runs in the page, and resolves a frame after the last notch, once the view has drawn it. */
async function wheelEachFrame({ selector, notches, deltaY }) {
  const target = document.querySelector(selector);
  if (!target) return false;
  const { left, top, width, height } = target.getBoundingClientRect();
  const at = { bubbles: true, cancelable: true, clientX: left + width / 2, clientY: top + height / 2 };
  for (let notch = 0; notch < notches; notch += 1) {
    await new Promise((resolve) => requestAnimationFrame(resolve));
    target.dispatchEvent(new WheelEvent('wheel', { ...at, deltaY }));
  }
  await new Promise((resolve) => requestAnimationFrame(resolve));
  return true;
}
