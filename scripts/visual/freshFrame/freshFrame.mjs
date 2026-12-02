import { PNG } from 'pngjs';
import { compareImages } from '../imageDelta.mjs';

/** Orbits, then puts the camera back with Reset Camera: a reverse drag lands a rounding off the pose. */
export async function checkOrbit(view) {
  const first = await view.capture();
  await view.orbit();
  await view.resetCamera();
  return { check: 'orbit', ...difference(first, await view.capture()) };
}

/** Compares the live view at `size` with a fresh view of that size, then back at its first size. */
export async function checkResize(view, size, freshCapture) {
  const first = await view.capture();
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
