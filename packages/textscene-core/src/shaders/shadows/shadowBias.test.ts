import { describe, expect, it } from 'vitest';
import {
  directionalShadowBias,
  directionalTransmittanceBias,
  omniShadowBias,
  spotShadowBias,
} from './shadowBias';

describe('directionalShadowBias', () => {
  it('is Godot’s own depth-range-free fraction, negated for three’s compare', () => {
    // `light_storage.cpp:722-723` sends `shadow_bias / 100 * bias_scale`, and
    // `renderer_scene_cull.cpp:2348` and `scene_forward_clustered.glsl:2304` cancel
    // the range. 0.1 at PCF radius 2 is 0.1 / 100 * 2 = 0.002.
    expect(directionalShadowBias(0.1, 2)).toBeCloseTo(-0.002, 12);
  });

  it('scales linearly with shadow_bias', () => {
    // 0.5 / 100 * 2 = 0.01.
    expect(directionalShadowBias(0.5, 2)).toBeCloseTo(-0.01, 12);
  });

  it('scales by soft_shadow_scale, as Godot does', () => {
    // `light_storage.cpp:723`: 0.1 / 100 * 1 = 0.001.
    expect(directionalShadowBias(0.1, 1)).toBeCloseTo(-0.001, 12);
  });

  it('is zero when the author zeroes the bias (edge case)', () => {
    expect(directionalShadowBias(0, 2)).toBe(-0);
  });
});

describe('directionalTransmittanceBias', () => {
  it('is Godot’s transmittance bias per world unit of the split’s range, unnegated', () => {
    // `light_storage.cpp:725`: 0.5 / 100 * 2 = 0.01.
    expect(directionalTransmittanceBias(0.5, 2)).toBeCloseTo(0.01, 12);
  });

  it('scales by soft_shadow_scale, as Godot does', () => {
    expect(directionalTransmittanceBias(0.5, 1)).toBeCloseTo(0.005, 12);
  });

  it('is zero when the author zeroes the bias (edge case)', () => {
    expect(directionalTransmittanceBias(0, 2)).toBe(0);
  });
});

describe('omniShadowBias', () => {
  it('keeps Godot’s default in world units, for the patched omni lookup', () => {
    // `light_storage.cpp:973` sends the default 0.1 (`light_3d.cpp:490`) unscaled.
    expect(omniShadowBias(undefined)).toBe(0.1);
  });

  it('keeps an authored bias as it is', () => {
    expect(omniShadowBias(0.25)).toBe(0.25);
  });

  it('keeps a zero bias (edge case)', () => {
    expect(omniShadowBias(0)).toBe(0);
  });

  it('passes a non-finite bias through (error case)', () => {
    expect(omniShadowBias(Number.NaN)).toBeNaN();
  });
});

describe('spotShadowBias', () => {
  it('scales SpotLight3D’s default by soft_shadow_scale, in Godot’s clip depth', () => {
    // 0.03 (`light_3d.cpp:681`) / 100 * 2 (`light_storage.cpp:1024`).
    expect(spotShadowBias({}, 2)).toBeCloseTo(0.0006, 12);
  });

  it.each([
    [1, 0.00015],
    [4, 0.0006],
  ])(
    'carries shadow_blur times the quality radius %s, which Godot folds into the spot bias alone',
    (radius, bias) => {
      expect(spotShadowBias({ shadow_bias: 0.03, shadow_blur: 0.5 }, radius)).toBeCloseTo(bias, 12);
    }
  );

  it('scales a light with a size by the blur alone, as its scale skips the quality radius', () => {
    // 0.03 / 100 * 0.5 (`light_storage.cpp:1015-1024`).
    expect(spotShadowBias({ shadow_bias: 0.03, shadow_blur: 0.5, light_size: 0.2 }, 4)).toBeCloseTo(
      0.00015,
      12
    );
  });

  it('is zero for a light with no blur (edge case)', () => {
    expect(spotShadowBias({ shadow_bias: 0.03, shadow_blur: 0 }, 2)).toBe(0);
  });

  it('passes a non-finite bias through (error case)', () => {
    expect(spotShadowBias({ shadow_bias: Number.NaN }, 2)).toBeNaN();
  });
});
