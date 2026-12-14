/**
 * Row order of RGBA pixels. A typed-array `DataTexture` without `flipY` runs bottom-up in this
 * previewer, as UV v = 0 reads it, and a decoded image and Godot's `Image` run top-down.
 */

import { perObject } from '@textscene/utils/perObject';
import { emptyLike, type Pixels, type PlainPixelsOf } from './emptyLike';

/**
 * `rgba`'s rows in reverse order, floats and half-float bits in their own type and bytes in a
 * plain `Uint8Array`. Reversing twice gives back the input.
 *
 * @canonical Row order of RGBA pixels
 */
export function reversedRows<Source extends Pixels>(
  rgba: Source,
  width: number,
  height: number
): PlainPixelsOf<Source> {
  const reversed = emptyLike(rgba, rgba.length);
  const rowTexels = width * 4;
  for (let row = 0; row < height; row++) {
    reversed.set(rgba.subarray(row * rowTexels, (row + 1) * rowTexels), (height - 1 - row) * rowTexels);
  }
  return reversed;
}

/** Read floats as bits so even signalling NaNs survive a swap. */
const floatWords = perObject(
  (rgba: Float32Array) => new Uint32Array(rgba.buffer, rgba.byteOffset, rgba.length),
  { stamp: (rgba) => rgba.length }
);

/** Only reverseRowsInPlace writes this row, reading it back before returning. */
let firstRow = new Uint32Array(0);

/**
 * Save the first row once. Its space holds each interior pair's top row during the two copies.
 *
 * @canonical Row order of RGBA pixels
 * @perFrame
 */
export function reverseRowsInPlace(rgba: Pixels, width: number, height: number): void {
  const stride = width * 4;
  if (
    !Number.isSafeInteger(width) ||
    width < 0 ||
    !Number.isSafeInteger(height) ||
    height < 0 ||
    stride * height > rgba.length
  )
    throw new RangeError('Expected complete RGBA rows');
  if (height < 2 || stride === 0) return;
  const data = rgba instanceof Float32Array ? floatWords(rgba) : rgba;
  if (firstRow.length < stride) firstRow = new Uint32Array(stride);
  for (let i = 0; i < stride; i++) firstRow[i] = data[i]!;
  const last = (height - 1) * stride;
  for (let top = stride, bottom = last - stride; top < bottom; top += stride, bottom -= stride) {
    data.copyWithin(0, top, top + stride);
    data.copyWithin(top, bottom, bottom + stride);
    data.copyWithin(bottom, 0, stride);
  }
  data.copyWithin(0, last, last + stride);
  for (let i = 0; i < stride; i++) data[last + i] = firstRow[i]!;
}

/**
 * Whether `texture`'s pixels run bottom-up: a typed array that uploads without `flipY`. A typed
 * array with `flipY`, such as `applyAlphaBorderFix`'s readback of a decoded image, runs top-down.
 *
 * @canonical Row order of RGBA pixels
 */
export function isBottomUp(texture: { flipY: boolean; image: unknown }): boolean {
  return !texture.flipY && ArrayBuffer.isView((texture.image as { data?: unknown } | null)?.data);
}
