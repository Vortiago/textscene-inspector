/* global requestAnimationFrame */
import { CANVAS_2D_TESTIDS } from '../visual/previewServer.mjs';

const NUMBER = String.raw`(-?\d+(?:\.\d+)?(?:e-?\d+)?)`;
const FRAME_TRANSFORM = new RegExp(String.raw`translate\(${NUMBER}px, ${NUMBER}px\) scale\(${NUMBER}\)`);

/** The pan and zoom of a 2D frame's `transform`, or null for another shape. */
export function parseFrameView(transform) {
  const match = FRAME_TRANSFORM.exec(transform ?? '');
  return match ? { x: Number(match[1]), y: Number(match[2]), zoom: Number(match[3]) } : null;
}

export function formatFrameView(view) {
  return view ? `pan (${view.x}, ${view.y}) zoom ${view.zoom}` : 'no 2D frame';
}

export function frameViewsClose(a, b, tolerance) {
  return (
    a !== null &&
    b !== null &&
    ['x', 'y', 'zoom'].every((member) => Math.abs(a[member] - b[member]) <= tolerance)
  );
}

/** Frames the transform holds still before it counts as the view the world drew last. */
const STILL_FRAMES = 3;

/** The 2D stage's pan and zoom, once its frame has caught up with the view a render worker draws. */
export async function frameViewOf(page) {
  const transform = await page.getByTestId(CANVAS_2D_TESTIDS.frame).evaluate(
    (frame, stillFrames) =>
      new Promise((resolve) => {
        let last = frame.style.transform;
        let still = 0;
        const tick = () => {
          const now = frame.style.transform;
          still = now === last ? still + 1 : 0;
          last = now;
          if (still >= stillFrames) resolve(now);
          else requestAnimationFrame(tick);
        };
        requestAnimationFrame(tick);
      }),
    STILL_FRAMES
  );
  return parseFrameView(transform);
}

/** Drags the stage from its centre with a real mouse, through `steps` moves. */
export async function dragStage(page, { dx, dy = 0, steps = 8 }) {
  const stage = await page.getByTestId(CANVAS_2D_TESTIDS.stage).boundingBox();
  if (!stage) throw new Error('expected a visible 2D stage to drag, got none');
  const x = stage.x + stage.width / 2;
  const y = stage.y + stage.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + dx, y + dy, { steps });
  await page.mouse.up();
}
