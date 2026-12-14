import { describe, expect, it } from 'vitest';
import { isBottomUp, reverseRowsInPlace, reversedRows } from './reversedRows';

describe('reversedRows', () => {
  it('puts the last row first', () => {
    const rgba = Uint8Array.of(1, 1, 1, 1, 2, 2, 2, 2);

    expect([...reversedRows(rgba, 1, 2)]).toEqual([2, 2, 2, 2, 1, 1, 1, 1]);
  });

  it('keeps the texels of a row in order', () => {
    const rgba = Uint8Array.of(1, 1, 1, 1, 2, 2, 2, 2);

    expect([...reversedRows(rgba, 2, 1)]).toEqual([1, 1, 1, 1, 2, 2, 2, 2]);
  });

  it('copies a clamped array into a new plain one (edge case)', () => {
    const rgba = Uint8ClampedArray.of(9, 9, 9, 9);
    const reversed = reversedRows(rgba, 1, 1);

    expect(reversed).toBeInstanceOf(Uint8Array);
    expect(reversed).not.toBe(rgba);
  });

  it('keeps the floats of a float image', () => {
    expect(reversedRows(Float32Array.of(2, 2, 2, 2, 0.5, 0.5, 0.5, 0.5), 1, 2)).toEqual(
      Float32Array.of(0.5, 0.5, 0.5, 0.5, 2, 2, 2, 2)
    );
  });

  it('keeps the bits of a half-float image, such as a decoded OpenEXR atlas', () => {
    expect(reversedRows(Uint16Array.of(1, 1, 1, 1, 0x3c00, 0x3c00, 0x3c00, 0x3c00), 1, 2)).toEqual(
      Uint16Array.of(0x3c00, 0x3c00, 0x3c00, 0x3c00, 1, 1, 1, 1)
    );
  });

  it('gives an empty array for an empty image (error case)', () => {
    expect(reversedRows(new Uint8Array(0), 0, 0)).toHaveLength(0);
  });
});

describe('isBottomUp', () => {
  const pixels = { data: new Uint8Array(4), width: 1, height: 1 };

  it('is true for a typed array that uploads without flipY', () => {
    expect(isBottomUp({ flipY: false, image: pixels })).toBe(true);
  });

  it('is false for a typed array that uploads with flipY', () => {
    expect(isBottomUp({ flipY: true, image: pixels })).toBe(false);
  });

  it('is false for a decoded image, which has no typed array (edge case)', () => {
    expect(isBottomUp({ flipY: false, image: { width: 1, height: 1 } })).toBe(false);
  });
});

describe('reverseRowsInPlace', () => {
  it('rejects a missing row or fractional dimensions without overwriting any pixels', () => {
    const rgba = Uint8Array.of(1, 2, 3, 4, 5, 6, 7, 8);
    for (const [width, height] of [
      [1, 3],
      [0.5, 4],
      [-1, 2],
      [1, 1.5],
    ] as const)
      expect(() => reverseRowsInPlace(rgba, width, height)).toThrow(RangeError);
    expect([...rgba]).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
  });

  it('keeps each row whole across odd, even and empty images of every supported storage kind', () => {
    for (const View of [Uint8Array, Uint8ClampedArray, Uint16Array, Float32Array]) {
      for (const height of [0, 1, 2, 3, 4, 5, 6, 7, 8, 17]) {
        const image = new View(20 * height);
        for (let i = 0; i < image.length; i++) image[i] = (i + 41) % 251;
        const expected = reversedRows(image, 5, height);
        reverseRowsInPlace(image, 5, height);
        expect([...image]).toEqual([...expected]);
      }
    }
  });

  it('swaps a subview with no aligned word at its start and keeps the bytes outside it', () => {
    for (const View of [Uint8Array, Uint8ClampedArray, Uint16Array]) {
      const all = new View(26);
      for (let i = 0; i < all.length; i++) all[i] = i;
      const sub = all.subarray(1, 25);
      const expected = reversedRows(sub, 2, 3);
      reverseRowsInPlace(sub, 2, 3);
      expect([...all]).toEqual([0, ...expected, 25]);
      sub[0] = 200;
      reverseRowsInPlace(sub, 2, 3);
      expect(sub[16]).toBe(200);
    }
  });

  it('preserves every float bit, including signalling NaNs and negative zero in an offset image', () => {
    const bits = Uint32Array.of(9, 0x7f800001, 0x80000000, 0xdeadbeef, 0, 1, 2, 3, 4, 10);
    const rgba = new Float32Array(bits.buffer, 4, 8);
    const initial = [...bits];
    reverseRowsInPlace(rgba, 1, 2);
    expect([...bits]).toEqual([9, 1, 2, 3, 4, 0x7f800001, 0x80000000, 0xdeadbeef, 0, 10]);
    reverseRowsInPlace(rgba, 1, 2);
    expect([...bits]).toEqual(initial);
  });

  it('reads the latest aligned pixels when the same backing store is reused at another size', () => {
    const image = Uint8Array.from({ length: 48 }, (_, i) => i);
    for (const width of [4, 2, 1]) {
      image[0] = width + 71;
      const expected = reversedRows(image, width, 12 / width);
      reverseRowsInPlace(image, width, 12 / width);
      expect(image).toEqual(expected);
    }
  });

  it('gives the rows reversedRows gives, in the same array (odd row count)', () => {
    const rgba = Uint8Array.of(1, 1, 1, 1, 2, 2, 2, 2, 3, 3, 3, 3);
    const expected = reversedRows(rgba, 1, 3);

    reverseRowsInPlace(rgba, 1, 3);

    expect(rgba).toEqual(expected);
  });

  it('swaps the rows of an even count whole, keeping each row in order', () => {
    const rgba = Uint8Array.of(1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16);

    reverseRowsInPlace(rgba, 2, 2);

    expect([...rgba]).toEqual([9, 10, 11, 12, 13, 14, 15, 16, 1, 2, 3, 4, 5, 6, 7, 8]);
  });

  it('leaves a single row alone', () => {
    const rgba = Uint8Array.of(1, 2, 3, 4);

    reverseRowsInPlace(rgba, 1, 1);

    expect([...rgba]).toEqual([1, 2, 3, 4]);
  });
});
