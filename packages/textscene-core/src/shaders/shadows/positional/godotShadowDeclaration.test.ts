import { describe, expect, it } from 'vitest';
import { positionalShadowDeclaration } from './godotShadowDeclaration';

const SOFT_LOW_RADIUS = 2;

describe('positionalShadowDeclaration', () => {
  it('keeps a zero caster mask separate from the light pairing mask', () => {
    expect(
      positionalShadowDeclaration({ light_cull_mask: 2, shadow_caster_mask: 0 }, SOFT_LOW_RADIUS)
    ).toMatchObject({
      cullMask: 2,
      casterMask: 0,
    });
  });

  it('declares the raw biases and blur that the light’s row reads', () => {
    const properties = {
      shadow_normal_bias: 2.5,
      shadow_bias: 0.3,
      shadow_blur: 1.5,
      shadow_transmittance_bias: 0.2,
    };
    expect(positionalShadowDeclaration(properties, SOFT_LOW_RADIUS)).toEqual({
      normalBias: 2.5,
      qualityRadius: SOFT_LOW_RADIUS,
      bias: 0.3,
      blur: 1.5,
      transmittanceBias: 0.2,
    });
  });

  it.each([1, 4])("declares the project quality's radius %s for the light's row", (radius) => {
    expect(positionalShadowDeclaration({}, radius).qualityRadius).toBe(radius);
  });

  it('takes Godot’s class defaults for the properties the scene leaves out (edge case)', () => {
    // light_3d.cpp:491, :489
    expect(positionalShadowDeclaration({}, SOFT_LOW_RADIUS)).toEqual({
      normalBias: 1,
      qualityRadius: SOFT_LOW_RADIUS,
      blur: 1,
      transmittanceBias: 0.05,
    });
  });

  it('leaves an unset bias to the class, as a SpotLight3D’s default differs (light_3d.cpp:681)', () => {
    expect(positionalShadowDeclaration({}, SOFT_LOW_RADIUS).bias).toBeUndefined();
  });

  it('keeps a zero normal bias rather than the default (edge case)', () => {
    expect(positionalShadowDeclaration({ shadow_normal_bias: 0 }, SOFT_LOW_RADIUS).normalBias).toBe(0);
  });

  it('passes a non-finite blur through (error case)', () => {
    expect(positionalShadowDeclaration({ shadow_blur: Number.NaN }, SOFT_LOW_RADIUS).blur).toBeNaN();
  });

  it('declares an omni light in Dual Paraboloid mode', () => {
    expect(positionalShadowDeclaration({ omni_shadow_mode: 0 }, SOFT_LOW_RADIUS).isDualParaboloid).toBe(true);
  });

  it('declares no mode for Cube mode, the class default, or a spot light (edge case)', () => {
    expect(positionalShadowDeclaration({ omni_shadow_mode: 1 }, SOFT_LOW_RADIUS)).not.toHaveProperty(
      'isDualParaboloid'
    );
    expect(positionalShadowDeclaration({}, SOFT_LOW_RADIUS)).not.toHaveProperty('isDualParaboloid');
  });
});
