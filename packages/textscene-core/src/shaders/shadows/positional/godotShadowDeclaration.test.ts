import { describe, expect, it } from 'vitest';
import { positionalShadowDeclaration } from './godotShadowDeclaration';

describe('positionalShadowDeclaration', () => {
  it('keeps a zero caster mask separate from the light pairing mask', () => {
    expect(positionalShadowDeclaration({ light_cull_mask: 2, shadow_caster_mask: 0 })).toMatchObject({
      cullMask: 2,
      casterMask: 0,
    });
  });

  it('declares the authored normal bias, and the blur as the kernel of a light without a size', () => {
    // `soft_shadow_scale` is `shadow_blur` times the Soft Low radius of 2.
    expect(positionalShadowDeclaration({ shadow_normal_bias: 2.5, shadow_blur: 0.5 })).toMatchObject({
      normalBias: 2.5,
      softShadowRadius: 1,
    });
  });

  it('declares the penumbra of a light with a size and a blur, scaled by the blur alone', () => {
    expect(positionalShadowDeclaration({ light_size: 0.5, shadow_blur: 2 }).softShadowRadius).toBe(-1);
  });

  it('filters a light with a size but no blur (edge case)', () => {
    expect(positionalShadowDeclaration({ light_size: 0.5, shadow_blur: 0 }).softShadowRadius).toBe(0);
  });

  it('declares the raw bias, blur and transmittance bias a translated surface’s row reads', () => {
    const declaration = positionalShadowDeclaration({
      shadow_bias: 0.3,
      shadow_blur: 1.5,
      shadow_transmittance_bias: 0.2,
    });
    expect([declaration.bias, declaration.blur, declaration.transmittanceBias]).toEqual([0.3, 1.5, 0.2]);
  });

  it('takes Godot’s class defaults for the properties the scene leaves out (edge case)', () => {
    // `light_3d.cpp:491` and `:489` set both to 1, and `:478` the size to 0.
    expect(positionalShadowDeclaration({})).toEqual({
      normalBias: 1,
      softShadowRadius: 2,
      blur: 1,
      transmittanceBias: 0.05,
    });
  });

  it('leaves an unset bias to the class, as a SpotLight3D’s default differs (light_3d.cpp:681)', () => {
    expect(positionalShadowDeclaration({}).bias).toBeUndefined();
  });

  it('keeps a zero normal bias rather than the default (edge case)', () => {
    expect(positionalShadowDeclaration({ shadow_normal_bias: 0 }).normalBias).toBe(0);
  });

  it('passes a non-finite blur through (error case)', () => {
    expect(positionalShadowDeclaration({ shadow_blur: Number.NaN }).softShadowRadius).toBeNaN();
  });

  it('declares an omni light in Dual Paraboloid mode', () => {
    expect(positionalShadowDeclaration({ omni_shadow_mode: 0 }).isDualParaboloid).toBe(true);
  });

  it('declares no mode for Cube mode, the class default, or a spot light (edge case)', () => {
    expect(positionalShadowDeclaration({ omni_shadow_mode: 1 })).not.toHaveProperty('isDualParaboloid');
    expect(positionalShadowDeclaration({})).not.toHaveProperty('isDualParaboloid');
  });
});
