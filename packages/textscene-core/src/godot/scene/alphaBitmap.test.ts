import { describe, expect, it } from 'vitest';
import { alphaBitmapBit, createAlphaBitmap } from './alphaBitmap.js';

describe('createAlphaBitmap', () => {
  it.each([
    ['an alpha of 0', 0, false],
    ['the last alpha at the threshold', 25, false],
    ['the first alpha past the threshold', 26, true],
    ['an alpha of 255', 255, true],
  ])('sets a texel for %s: %s', (_case, alpha, isSet) => {
    expect(
      alphaBitmapBit(
        createAlphaBitmap(1, 1, () => alpha),
        0,
        0
      )
    ).toBe(isSet);
  });

  it('keeps each texel of a row-major image apart across a byte boundary', () => {
    const alphas = [255, 0, 0, 0, 0, 0, 0, 0, 0, 255];
    const bitmap = createAlphaBitmap(5, 2, (i) => alphas[i]!);
    expect([
      alphaBitmapBit(bitmap, 0, 0),
      alphaBitmapBit(bitmap, 1, 0),
      alphaBitmapBit(bitmap, 4, 1),
    ]).toEqual([true, false, true]);
  });
});
