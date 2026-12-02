import { PNG } from 'pngjs';
import { compareImages } from '../imageDelta.mjs';
import { isUniformImage } from '../preview/capture.mjs';

/** A reset, not the reverse move: a move back lands a rounding off the view. */
export async function checkNavigation(view, fresh) {
  const expected = drawnFrame(await fresh.afterReset());
  await view.navigate();
  await view.resetView();
  return { check: view.navigation, ...difference(expected, await view.capture()) };
}

/** Compares the live view at `size` with a fresh view of that size, then back at its first size. */
export async function checkResize(view, size, fresh) {
  const first = drawnFrame(await view.capture());
  const start = sizeOf(first);
  await view.resize(size);
  const resized = difference(await fresh.at(size), await view.capture());
  await view.resize(start);
  const back = difference(first, await view.capture());
  return [
    { check: `resize to ${sizeText(size)}`, ...resized },
    { check: `resize back to ${sizeText(start)}`, ...back },
  ];
}

/** Two frames of one colour match whatever a buffer kept, so they would pass a stale view. */
function drawnFrame(frame) {
  if (isUniformImage(frame)) {
    throw new Error(
      'the scene draws nothing where the checks start (the opening pose in 3D, the fitted view in 2D), ' +
        'so a stale frame would look the same as a fresh one'
    );
  }
  return frame;
}

function difference(fresh, live) {
  const result = compareImages(fresh, live);
  if (!result.sizeMismatch) return { changedPixels: result.changedPixels };
  const { expected, actual } = result.sizeMismatch;
  return { sizeMismatch: `fresh ${sizeText(expected)} versus live ${sizeText(actual)}` };
}

function sizeOf(buffer) {
  const { width, height } = PNG.sync.read(buffer);
  return { width, height };
}

export function sizeText({ width, height }) {
  return `${width}x${height}`;
}
