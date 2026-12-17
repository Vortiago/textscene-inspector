/* global document, requestAnimationFrame, PointerEvent */

import { compareImages } from '../visual/imageDelta.mjs';
import { CANVAS_2D_TESTIDS } from '../visual/previewServer.mjs';
import { CANVAS_CAPTURE } from '../visual/preview/appContract.mjs';
import { openLiveView } from '../visual/freshFrame/liveView.mjs';
import { frameViewOf } from './stage2D.mjs';
import { grabbedWorkerFrames, installWorkerFrameGrab, setWorkerFrameGrab } from './workerFrameGrab.mjs';

export const PAN_LIGHT_EDGE_FIXTURE = 'unit-pointlight2d-pan-light-edge.tscn';

/** Edge's rect crosses the left view edge between offsets 42 and 48, so the sweep passes it both ways. */
const STEP_PX = 6;
const STEPS_EACH_WAY = 12;

/** A step of 2/255 is a rounding, not a light. */
const CHANNEL_TOLERANCE = 2;

/** Pans one step a frame out and back, and grabs each frame in the frame that draws it. */
export async function runPanLightEdge2DScenario(browser, baseUrl) {
  const scene = { fixture: PAN_LIGHT_EDGE_FIXTURE, mode: '2d' };
  const view = await openLiveView(browser, baseUrl, scene, CANVAS_CAPTURE);
  try {
    await view.capture();
    const [renderWorker] = view.page.workers();
    const sweep = {
      stageTestId: CANVAS_2D_TESTIDS.stage,
      frameTestId: CANVAS_2D_TESTIDS.frame,
      step: STEP_PX,
      steps: STEPS_EACH_WAY,
    };
    if (!renderWorker) {
      const shots = await view.page.evaluate(sweepEachFrame, { ...sweep, isGrabbing: true });
      return { shots: shots.map(({ offset, url }) => ({ offset, png: pngOf(url) })) };
    }
    return { shots: await sweepInWorker(view.page, renderWorker, sweep) };
  } finally {
    await view.close();
  }
}

/** The sweep with each frame grabbed in the render worker that draws it, by the pan it drew. */
async function sweepInWorker(page, worker, sweep) {
  await worker.evaluate(installWorkerFrameGrab);
  // The frame shows the view the worker drew last.
  const startPanX = (await frameViewOf(page)).x;
  await worker.evaluate(setWorkerFrameGrab, true);
  await page.evaluate(sweepEachFrame, { ...sweep, isGrabbing: false });
  await worker.evaluate(setWorkerFrameGrab, false);
  const frames = await worker.evaluate(grabbedWorkerFrames);
  return frames.map(({ panX, url }) => ({ offset: Math.round(panX - startPanX), png: pngOf(url) }));
}

function pngOf(dataUrl) {
  return Buffer.from(dataUrl.slice(dataUrl.indexOf(',') + 1), 'base64');
}

/** Runs in the page: a frame a step, then the canvas as it stands at the end of that frame. */
async function sweepEachFrame({ stageTestId, frameTestId, step, steps, isGrabbing }) {
  const canvas = document.querySelector('canvas');
  const chromeFrame = document.querySelector(`[data-testid="${frameTestId}"]`);
  // A worker under a software GPU draws slower than the page: each move waits up to 10 s for its frame.
  const MAX_DRAW_FRAMES = 600;
  const drawnFrame = (next) => {
    const before = chromeFrame.style.transform;
    let frames = 0;
    const wait = () =>
      chromeFrame.style.transform !== before || ++frames > MAX_DRAW_FRAMES
        ? next()
        : requestAnimationFrame(wait);
    requestAnimationFrame(wait);
  };
  const stage = document.querySelector(`[data-testid="${stageTestId}"]`);
  const { left, top, width, height } = stage.getBoundingClientRect();
  const startX = left + width / 2;
  const y = top + height / 2;
  const pointer = (type, x, dx) =>
    stage.dispatchEvent(
      new PointerEvent(type, {
        bubbles: true,
        clientX: x,
        clientY: y,
        movementX: dx,
        button: 0,
        buttons: 1,
        pointerId: 1,
        pointerType: 'mouse',
        isPrimary: true,
      })
    );
  const grab = document.createElement('canvas');
  grab.width = canvas.width;
  grab.height = canvas.height;
  const grabContext = grab.getContext('2d', { willReadFrequently: true });
  const moves = [...Array(steps).fill(step), ...Array(steps).fill(-step)];
  const shots = [];
  let x = startX;
  pointer('pointerdown', x, 0);
  await new Promise((done) => {
    let index = -1;
    const frame = () => {
      if (index >= 0 && isGrabbing) {
        grabContext.drawImage(canvas, 0, 0);
        shots.push({ offset: Math.round(x - startX), url: grab.toDataURL() });
      }
      index += 1;
      if (index >= moves.length) return done();
      x += moves[index];
      pointer('pointermove', x, moves[index]);
      if (isGrabbing) requestAnimationFrame(frame);
      else drawnFrame(frame);
    };
    // Two frames first: the press settles before the first move.
    requestAnimationFrame(() => requestAnimationFrame(frame));
  });
  pointer('pointerup', x, 0);
  return shots;
}

/** Each offset the sweep drew twice, out and back, with the pixels the two frames disagree on. */
export function sweepPairs(shots, differ = pixelsOver) {
  const byOffset = new Map();
  for (const shot of shots) byOffset.set(shot.offset, [...(byOffset.get(shot.offset) ?? []), shot]);
  return [...byOffset]
    .filter(([, drawn]) => drawn.length === 2)
    .map(([offset, [out, back]]) => ({ offset, changedPixels: differ(out.png, back.png) }));
}

function pixelsOver(expected, actual) {
  return compareImages(expected, actual, { overDelta: CHANNEL_TOLERANCE }).over.pixels;
}

/** Records the scenario's claims on `gate`. */
export function checkPanLightEdge2D(gate, { shots }, differ = pixelsOver) {
  const label = '[pan light edge 2D]';
  const first = shots[0];
  const farthest = shots[STEPS_EACH_WAY - 1];
  gate.check(
    first !== undefined && farthest !== undefined && differ(first.png, farthest.png) > 0,
    `${label} the sweep drew the same frame at both ends, so it never moved a light across the view edge`
  );
  for (const { offset, changedPixels } of sweepPairs(shots, differ)) {
    gate.check(
      changedPixels === 0,
      `${label} at offset ${offset} px the frame out and the frame back differ in ${changedPixels} px: ` +
        'a frame drew the lights of the frame before'
    );
  }
}

export function measurePanLightEdge2D({ shots }) {
  const lagged = sweepPairs(shots)
    .map(({ offset, changedPixels }) => `${offset}=${changedPixels}`)
    .join(' ');
  return `pan light edge 2D  pixels over 2/255 between out and back  ${lagged}`;
}
