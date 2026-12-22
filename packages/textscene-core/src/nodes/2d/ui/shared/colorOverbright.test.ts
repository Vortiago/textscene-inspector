import { describe, expect, it } from 'vitest';
import { isColorOverbright, overbrightIndicatorSize } from './colorOverbright';

describe('isColorOverbright', () => {
  // scene/gui/color_picker.cpp:56-58: any channel strictly greater than 1.
  it('is false for every channel within [0,1]', () => {
    expect(isColorOverbright({ r: 1, g: 0.5, b: 0 })).toBe(false);
  });

  it('is true when the red channel exceeds 1', () => {
    expect(isColorOverbright({ r: 1.2, g: 0, b: 0 })).toBe(true);
  });

  it('is true at the boundary-adjacent green/blue channels too', () => {
    expect(isColorOverbright({ r: 0, g: 1.0001, b: 0 })).toBe(true);
    expect(isColorOverbright({ r: 0, g: 0, b: 1.0001 })).toBe(true);
  });
});

describe('overbrightIndicatorSize', () => {
  it('is the size of the texture a Theme gives', () => {
    expect(overbrightIndicatorSize({ overbright_indicator: { x: 24, y: 18 } }, 2)).toEqual({ x: 24, y: 18 });
  });

  it('is the vendored icon at the theme scale without one, or while the texture loads', () => {
    expect(overbrightIndicatorSize({}, 2)).toEqual({ x: 32, y: 32 });
    expect(overbrightIndicatorSize({ overbright_indicator: null }, 1)).toEqual({ x: 16, y: 16 });
  });

  it.each([
    [1.1, 18],
    [1.15, 18],
    [1.25, 20],
  ])('rounds the vendored icon at a theme scale of %s', (scale, side) => {
    // The size of the theme's `overbright_indicator` in Godot 4.6.3.
    expect(overbrightIndicatorSize({}, scale)).toEqual({ x: side, y: side });
  });
});
