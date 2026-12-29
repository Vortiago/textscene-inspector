import { describe, expect, it } from 'vitest';
import { castColour } from './castColour';

describe('castColour', () => {
  it('is the collision colour for an enabled cast', () => {
    expect(castColour(true)).toEqual({ r: 0, g: 0.6, b: 0.7, a: 0.42 });
  });

  // ray_cast_2d.cpp:227
  it('is the value of that colour as a grey at the same alpha for a disabled cast', () => {
    expect(castColour(false)).toEqual({ r: 0.7, g: 0.7, b: 0.7, a: 0.42 });
  });

  it('keeps the collision colour as it is after a disabled cast read it (edge case)', () => {
    castColour(false);

    expect(castColour(true)).toEqual({ r: 0, g: 0.6, b: 0.7, a: 0.42 });
  });
});
