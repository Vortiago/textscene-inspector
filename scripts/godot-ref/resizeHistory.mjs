import { compareImageData, compareImages } from '../visual/imageDelta.mjs';

// Godot and WebGL can round a blend differently. This bound applies only across engines.
const ROUNDING_FLOOR = 1;

/** Require both full frames and each channel's signed change to agree with Godot. */
export function resizeHistory(direct, resized) {
  if (!direct || !resized) return null;
  const godot = compareImageData(direct.reference, resized.reference);
  if (godot.sizeMismatch || godot.maxChannelDelta <= ROUNDING_FLOOR) return null;
  for (const { reference, preview } of [direct, resized]) {
    const difference = compareImageData(reference, preview);
    if (difference.sizeMismatch || difference.maxChannelDelta > ROUNDING_FLOOR) return null;
  }
  for (let i = 0; i < direct.reference.data.length; i++) {
    const expected = resized.reference.data[i] - direct.reference.data[i];
    const actual = resized.preview.data[i] - direct.preview.data[i];
    if (Math.abs(expected - actual) > ROUNDING_FLOOR) return null;
  }
  return { godotPixels: godot.changedPixels };
}

/** Compare the new drawing buffer to the live frame byte for byte, retaining the direct-open count. */
export function checkResizeDraw(check, history, rebuilt, live) {
  const delta = compareImages(rebuilt, live);
  if (delta.sizeMismatch) throw new Error('The rebuilt drawing buffer has the wrong size');
  const resize = { directPixels: check.changedPixels, ...history };
  return { check: check.check, changedPixels: delta.changedPixels, resize };
}
