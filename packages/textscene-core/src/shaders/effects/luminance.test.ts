import { describe, expect, it } from 'vitest';
import { LuminanceBuffers } from './luminance.js';

const sizesOf = (buffers: LuminanceBuffers) => buffers.reduce.map((target) => [target.width, target.height]);

describe('LuminanceBuffers', () => {
  it('reduces a frame by eight a side down to one texel (luminance.cpp:62-95)', () => {
    expect(sizesOf(new LuminanceBuffers([640, 100]))).toEqual([
      [80, 12],
      [10, 1],
      [1, 1],
    ]);
  });

  it('keeps one reduction for a frame smaller than a block (edge case)', () => {
    expect(sizesOf(new LuminanceBuffers([4, 4]))).toEqual([[1, 1]]);
  });

  it('starts the luminance as one texel', () => {
    const { current } = new LuminanceBuffers([64, 64]);
    expect([current.width, current.height]).toEqual([1, 1]);
  });
});
