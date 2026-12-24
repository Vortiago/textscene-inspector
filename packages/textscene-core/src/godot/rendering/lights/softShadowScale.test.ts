import { describe, expect, it } from 'vitest';
import { softShadowScale } from './softShadowScale';

describe('softShadowScale', () => {
  it.each([
    [1, 1],
    [2, 2],
    [4, 4],
  ])('is the blur times the quality radius %s', (radius, scale) => {
    // renderer_scene_render_rd.cpp:1197, :1207, :1222
    expect(softShadowScale(1, 0, radius)).toBe(scale);
  });

  it('scales linearly with shadow_blur', () => {
    expect(softShadowScale(2.5, 0, 2)).toBe(5);
  });

  it('is zero for a light with no blur (edge case)', () => {
    expect(softShadowScale(0, 0, 2)).toBe(0);
  });

  it('is the blur alone for a light with an angular distance, which searches for blockers', () => {
    // `light_storage.cpp:697-703`: the quality radius is for PCF only.
    expect(softShadowScale(2.5, 1.5, 4)).toBe(2.5);
  });

  it('passes a non-finite blur through, as Godot multiplies it unchecked (error case)', () => {
    expect(softShadowScale(Number.NaN, 0, 2)).toBeNaN();
  });
});
