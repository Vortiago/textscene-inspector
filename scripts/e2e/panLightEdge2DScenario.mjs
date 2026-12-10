/* global document, requestAnimationFrame, PointerEvent */

import { compareImages } from '../visual/imageDelta.mjs';
import { CANVAS_2D_TESTIDS } from '../visual/previewServer.mjs';
import { CANVAS_CAPTURE } from '../visual/preview/appContract.mjs';
import { openLiveView } from '../visual/freshFrame/liveView.mjs';

export const PAN_LIGHT_EDGE_FIXTURE = 'unit-pointlight2d-pan-light-edge.tscn';

/** Each canvas item path draws the light lists its own way, so the sweep runs once on each. */
const CANVAS_ITEMS = ['classic', 'translated'];

/** Edge's rect crosses the left view edge between offsets 42 and 48, so the sweep passes it both ways. */
const STEP_PX = 6;
const STEPS_EACH_WAY = 12;

/** A step of 2/255 is a rounding, not a light. */
const CHANNEL_TOLERANCE = 2;

/** Pans one step a frame out and back, and grabs each frame in the frame that draws it. */
export async function runPanLightEdge2DScenario(browser, baseUrl) {
  const sweeps = {};
  for (const canvasItem of CANVAS_ITEMS) {
    const scene = { fixture: PAN_LIGHT_EDGE_FIXTURE, mode: '2d', canvasItem };
    const view = await openLiveView(browser, baseUrl, scene, CANVAS_CAPTURE);
    try {
      await view.capture();
      const shots = await view.page.evaluate(sweepEachFrame, {
        stageTestId: CANVAS_2D_TESTIDS.stage,
        step: STEP_PX,
        steps: STEPS_EACH_WAY,
      });
      sweeps[canvasItem] = shots.map(({ offset, url }) => ({ offset, png: pngOf(url) }));
    } finally {
      await view.close();
    }
  }
  return { sweeps };
}

function pngOf(dataUrl) {
  return Buffer.from(dataUrl.slice(dataUrl.indexOf(',') + 1), 'base64');
}

/** Runs in the page: a frame a step, then the canvas as it stands at the end of that frame. */
async function sweepEachFrame({ stageTestId, step, steps }) {
  const canvas = document.querySelector('canvas');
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
      if (index >= 0) {
        grabContext.drawImage(canvas, 0, 0);
        shots.push({ offset: Math.round(x - startX), url: grab.toDataURL() });
      }
      index += 1;
      if (index >= moves.length) return done();
      x += moves[index];
      pointer('pointermove', x, moves[index]);
      requestAnimationFrame(frame);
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
export function checkPanLightEdge2D(gate, { sweeps }, differ = pixelsOver) {
  for (const [canvasItem, shots] of Object.entries(sweeps)) {
    const label = `[pan light edge 2D, ${canvasItem}]`;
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
}

export function measurePanLightEdge2D({ sweeps }) {
  const lagged = Object.entries(sweeps).map(
    ([canvasItem, shots]) =>
      `${canvasItem}: ${sweepPairs(shots)
        .map(({ offset, changedPixels }) => `${offset}=${changedPixels}`)
        .join(' ')}`
  );
  return `pan light edge 2D  pixels over 2/255 between out and back  ${lagged.join(' | ')}`;
}
