import { PNG } from 'pngjs';
import { compareImages } from '../imageDelta.mjs';
import { isUniformImage } from '../preview/capture.mjs';

/** Orbits, then puts the camera back with Reset Camera: a reverse drag lands a rounding off the pose. */
export async function checkOrbit(view) {
  const first = await firstFrame(view);
  await view.orbit();
  await view.resetCamera();
  return { check: 'orbit', ...difference(first, await view.capture()) };
}

/** Compares the live view at `size` with a fresh view of that size, then back at its first size. */
export async function checkResize(view, size, freshCapture) {
  const first = await firstFrame(view);
  const start = sizeOf(first);
  await view.resize(size);
  const resized = difference(await freshCapture(size), await view.capture());
  await view.resize(start);
  const back = difference(first, await view.capture());
  return [
    { check: `resize to ${sizeText(size)}`, ...resized },
    { check: `resize back to ${sizeText(start)}`, ...back },
  ];
}

/** Two frames of one colour match whatever a buffer kept, so they would pass a stale view. */
async function firstFrame(view) {
  const frame = await view.capture();
  if (isUniformImage(frame)) {
    throw new Error('expected a scene that draws at the opening pose, got a frame of one colour');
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
