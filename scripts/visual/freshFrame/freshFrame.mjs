import { PNG } from 'pngjs';
import { compareImages } from '../imageDelta.mjs';
import { isUniformImage } from '../preview/capture.mjs';

/** A reset, not the reverse move: a move back lands a rounding off the view. */
export async function checkNavigation(view, freshAfterReset, onMismatch) {
  const expected = drawnFrame(freshAfterReset);
  await view.navigate();
  await view.resetView();
  return difference(view.navigation, expected, await view.capture(), onMismatch);
}

/** Compares the live view at the size of `freshAtSize` with that frame, then at the size it opened at. */
export async function checkResize(view, freshAtSize, onMismatch) {
  const first = drawnFrame(await view.capture());
  const start = sizeOf(first);
  const size = sizeOf(freshAtSize);
  await view.resize(size);
  const resized = await difference(
    `resize to ${sizeText(size)}`,
    freshAtSize,
    await view.capture(),
    onMismatch,
    [start, size]
  );
  await view.resize(start);
  const back = await difference(
    `resize back to ${sizeText(start)}`,
    first,
    await view.capture(),
    onMismatch,
    [start, size, start]
  );
  return [resized, back];
}

/** Two frames of one colour match whatever a buffer kept, so they would pass a stale view. */
function drawnFrame(frame) {
  if (isUniformImage(frame)) {
    throw new Error(
      'the scene draws nothing where the checks start in its opening view, ' +
        'so a stale frame would look the same as a fresh one'
    );
  }
  return frame;
}

async function difference(check, fresh, live, onMismatch, sizes) {
  const result = compareImages(fresh, live, { diff: Boolean(onMismatch) });
  if (result.sizeMismatch || result.changedPixels) {
    await onMismatch?.({ check, fresh, live, diff: result.diff, sizes });
  }
  if (!result.sizeMismatch) return { check, changedPixels: result.changedPixels };
  const { expected, actual } = result.sizeMismatch;
  return { check, sizeMismatch: `fresh ${sizeText(expected)} versus live ${sizeText(actual)}` };
}

function sizeOf(buffer) {
  const { width, height } = PNG.sync.read(buffer);
  return { width, height };
}

export function sizeText({ width, height }) {
  return `${width}x${height}`;
}
