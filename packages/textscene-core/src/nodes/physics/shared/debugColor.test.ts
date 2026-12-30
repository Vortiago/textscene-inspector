import { describe, expect, it } from 'vitest';
import { DEFAULT_COLLISION_DEBUG_COLOR, debugFillColour } from './debugColor';

describe('debugFillColour', () => {
  it('keeps the channels of the project colour at a sixteenth of its alpha, each cut to a byte', () => {
    expect(debugFillColour(DEFAULT_COLLISION_DEBUG_COLOR)).toEqual({
      r: 0,
      g: 153 / 255,
      b: 178 / 255,
      a: 6 / 255,
    });
  });

  it.each([
    [0, 0],
    [0.5, 7],
    [1, 15],
    [2, 31],
  ])('stores the fill of an alpha of %f as %i', (a, byte) => {
    expect(debugFillColour({ r: 1, g: 1, b: 1, a }).a * 255).toBe(byte);
  });
});
