import { describe, expect, it } from 'vitest';
import { colorFromOkHsl, okHslOfColor } from './okHsl';
import measured from './okHsl.godot.json';

// Each value is a float that Godot 4.6.3 prints in full.
type Triple = [number, number, number];

describe('okHslOfColor', () => {
  it('gives each float that `ok_hsl_h`, `ok_hsl_s` and `ok_hsl_l` give', () => {
    const ours = measured.okHslOfColor.map(({ color }) => {
      const [r, g, b] = color as Triple;
      const { h, s, l } = okHslOfColor({ r, g, b });
      return { color, hsl: [h, s, l] };
    });
    expect(ours).toEqual(measured.okHslOfColor);
  });

  it('reads the channels as floats', () => {
    const f = Math.fround;
    expect(okHslOfColor({ r: 0.2, g: 0.4, b: 0.6 })).toEqual(
      okHslOfColor({ r: f(0.2), g: f(0.4), b: f(0.6) })
    );
  });

  it('gives 0 for a part that is no number', () => {
    expect(okHslOfColor({ r: NaN, g: 0.5, b: 0.5 })).toEqual({ h: 0, s: 0, l: 0 });
  });
});

describe('colorFromOkHsl', () => {
  it('gives each float that `Color.from_ok_hsl` gives', () => {
    const ours = measured.colorFromOkHsl.map(({ hsl }) => {
      const [h, s, l] = hsl as Triple;
      const { r, g, b } = colorFromOkHsl({ h, s, l });
      return { hsl, color: [r, g, b] };
    });
    expect(ours).toEqual(measured.colorFromOkHsl);
  });

  it('gives an opaque colour without an alpha, and clamps the one it gets', () => {
    const grey = { h: 0, s: 0, l: 0.5 };
    expect(colorFromOkHsl(grey).a).toBe(1);
    expect(colorFromOkHsl(grey, 0.25).a).toBe(0.25);
    expect(colorFromOkHsl(grey, 2).a).toBe(1);
  });

  it('gives white and black at the lightness ends, whatever the hue', () => {
    expect(colorFromOkHsl({ h: 0.3, s: 1, l: 1 })).toEqual({ r: 1, g: 1, b: 1, a: 1 });
    expect(colorFromOkHsl({ h: 0.3, s: 1, l: 0 })).toEqual({ r: 0, g: 0, b: 0, a: 1 });
  });
});
