import { describe, expect, it } from 'vitest';
import { panoramaToDualParaboloid } from './panoramaToDualParaboloid.js';
import type { GodotImage } from './godotImage.js';

const SIZE = 16;

/** A panorama whose upper half, the sky, is white and whose lower half is black. */
function skyOverGround(): GodotImage {
  const data = new Uint8Array(SIZE * SIZE * 4);
  for (let row = 0; row < SIZE / 2; row++) data.fill(255, row * SIZE * 4, (row + 1) * SIZE * 4);
  return { width: SIZE, height: SIZE, data };
}

const redAt = (image: GodotImage, column: number, row: number) => image.data[(row * SIZE + column) * 4];

describe('panoramaToDualParaboloid', () => {
  it('keeps the size and a single colour', () => {
    const data = new Uint8Array(SIZE * SIZE * 4).fill(90);
    const converted = panoramaToDualParaboloid({ width: SIZE, height: SIZE, data });
    expect([converted.width, converted.height]).toEqual([SIZE, SIZE]);
    expect(new Set(converted.data)).toEqual(new Set([90]));
  });

  it('draws the sky at the first row of each paraboloid and the ground at its last', () => {
    const converted = panoramaToDualParaboloid(skyOverGround());
    const middle = SIZE / 2;
    expect([
      redAt(converted, middle, 0),
      redAt(converted, middle, middle - 1),
      redAt(converted, middle, middle),
      redAt(converted, middle, SIZE - 1),
    ]).toEqual([255, 0, 255, 0]);
  });
});
