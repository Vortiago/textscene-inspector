import type { Transform2DColumns } from '../../godot/math/transform2d.js';

/**
 * Float32 would hide small changes in placement.
 * @canonical Write a Transform2D into a canvas light key
 * @perFrame
 */
export function writeLightTransform(key: Float64Array, at: number, t: Transform2DColumns): void {
  key[at] = t.a;
  key[at + 1] = t.b;
  key[at + 2] = t.c;
  key[at + 3] = t.d;
  key[at + 4] = t.tx;
  key[at + 5] = t.ty;
}

/**
 * A NaN input counts as moved every time.
 * @canonical Compare the live prefix of two canvas light keys
 * @perFrame
 */
export function sameLightInputs(a: Float64Array, b: Float64Array, length: number): boolean {
  for (let index = 0; index < length; index++) if (a[index] !== b[index]) return false;
  return true;
}
