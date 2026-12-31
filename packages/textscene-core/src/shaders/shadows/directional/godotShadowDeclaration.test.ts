import { describe, it, expect } from 'vitest';
import { directionalShadowDeclaration } from './godotShadowDeclaration';
import { directionalShadowBias, directionalTransmittanceBias } from '../shadowBias';
import { DirectionalShadowMode } from '../../../godot/rendering/lights/directionalShadow';
import { DirectionalLightSkyMode } from '../../../godot/rendering/lights/directionalLightSkyMode';

type ShadowProperties = Parameters<typeof directionalShadowDeclaration>[0];

/** The declaration of a light in a Forward+ project at Soft Low, whose radius is 2. */
function declared(properties: ShadowProperties) {
  return directionalShadowDeclaration(properties, 'forward_plus', 2);
}

describe('directionalShadowDeclaration', () => {
  it('declares the authored shadow properties', () => {
    const declaration = declared({
      shadow_enabled: true,
      shadow_bias: 0.5,
      shadow_blur: 2,
      shadow_normal_bias: 1.5,
      directional_shadow_mode: DirectionalShadowMode.PARALLEL_2_SPLITS,
      directional_shadow_split_1: 0.3,
      directional_shadow_split_2: 0.4,
      directional_shadow_split_3: 0.9,
      directional_shadow_blend_splits: true,
      directional_shadow_max_distance: 80,
      directional_shadow_pancake_size: 5,
      directional_shadow_fade_start: 0.5,
      shadow_caster_mask: 6,
    });
    expect(declaration).toEqual({
      maxDistance: 80,
      pancakeSize: 5,
      flattensNearCasters: true,
      fadeStart: 0.5,
      depthBias: directionalShadowBias(0.5, 4),
      casterBias: 0,
      normalBias: 1.5,
      transmittanceBias: directionalTransmittanceBias(0.05, 4),
      filterRadius: 4,
      softShadowAngle: 0,
      drawsSoftShadow: false,
      splitCount: 2,
      splitOffsets: [0.3, 0.4, 0.9],
      blendSplits: true,
      sharesAtlas: true,
      casterMask: 6,
    });
  });

  it('declares Godot’s class default for every property left out (edge case)', () => {
    // `light_3d.cpp:483-490` and `:600-608`.
    expect(declared({ shadow_enabled: true })).toEqual({
      maxDistance: 100,
      pancakeSize: 20,
      flattensNearCasters: true,
      fadeStart: 0.8,
      depthBias: directionalShadowBias(0.1, 2),
      casterBias: 0,
      normalBias: 2,
      transmittanceBias: directionalTransmittanceBias(0.05, 2),
      filterRadius: 2,
      softShadowAngle: 0,
      drawsSoftShadow: false,
      splitCount: 4,
      splitOffsets: [0.1, 0.2, 0.5],
      blendSplits: false,
      sharesAtlas: true,
    });
  });

  it.each([1, 4])("spreads the kernel and the biases over the project quality's radius %s", (radius) => {
    // light_storage.cpp:700, :723-725
    const declaration = directionalShadowDeclaration({ shadow_enabled: true }, 'forward_plus', radius);
    expect(declaration.filterRadius).toBe(radius);
    expect(declaration.depthBias).toBe(directionalShadowBias(0.1, radius));
    expect(declaration.transmittanceBias).toBe(directionalTransmittanceBias(0.05, radius));
  });

  it('keeps the blur alone for a light with an angular distance, whatever the radius', () => {
    const properties = { shadow_enabled: true, shadow_blur: 1.5, light_angular_distance: 2 };
    expect(directionalShadowDeclaration(properties, 'forward_plus', 4).filterRadius).toBe(1.5);
  });

  it('declares a kernel of zero radius for a light with no blur (edge case)', () => {
    // `light_storage.cpp:697-703`: 0 * 2. Every PCF tap then reads the centre texel.
    expect(declared({ shadow_enabled: true, shadow_blur: 0 }).filterRadius).toBe(0);
  });

  it('declares the blocker search of a light with an angular distance', () => {
    // `light_storage.cpp:676-703`: tan(45°) = 1, and the blur alone spreads the search.
    const declaration = declared({
      shadow_enabled: true,
      shadow_blur: 1.5,
      light_angular_distance: 45,
    });
    expect(declaration.softShadowAngle).toBeCloseTo(1, 12);
    expect(declaration.filterRadius).toBe(1.5);
    expect(declaration.drawsSoftShadow).toBe(true);
  });

  it('scales the depth bias by the search’s spread, without the quality radius', () => {
    // `light_storage.cpp:700-702`, `:723`: 0.1 / 100 * 1.
    const declaration = declared({ shadow_enabled: true, light_angular_distance: 2 });
    expect(declaration.depthBias).toBeCloseTo(-0.001, 12);
  });

  it('declares no blocker search for an angular distance without a blur (edge case)', () => {
    const declaration = declared({
      shadow_enabled: true,
      shadow_blur: 0,
      light_angular_distance: 2,
    });
    expect(declaration.drawsSoftShadow).toBe(false);
    expect(declaration.softShadowAngle).toBeGreaterThan(0);
  });

  it('declares no blocker search for a light that lights only the sky (edge case)', () => {
    // `light_storage.cpp:632` skips a Sky Only light before `:680-686` can turn the search on.
    const declaration = declared({
      shadow_enabled: true,
      light_angular_distance: 2,
      sky_mode: DirectionalLightSkyMode.SKY_ONLY,
    });
    expect(declaration.drawsSoftShadow).toBe(false);
  });

  it('declares no share of the atlas for a light that lights only the sky (edge case)', () => {
    const declaration = declared({
      shadow_enabled: true,
      sky_mode: DirectionalLightSkyMode.SKY_ONLY,
    });
    expect(declaration.sharesAtlas).toBe(false);
  });

  it('declares no split, but a share, for a mode Godot sets up no split for (error case)', () => {
    // `renderer_scene_cull.cpp:2155-2166` has no default case, and `:3271` ignores the mode.
    const declaration = declared({ shadow_enabled: true, directional_shadow_mode: 3 });
    expect(declaration.splitCount).toBe(0);
    expect(declaration.sharesAtlas).toBe(true);
  });

  it('biases the casters, not the receivers, in a gl_compatibility project', () => {
    // `rasterizer_scene_gles3.cpp:2136-2137`, and no depth bias at `scene.glsl:775-788`.
    const declaration = directionalShadowDeclaration(
      { shadow_enabled: true, shadow_bias: 0.5 },
      'gl_compatibility',
      2
    );
    expect([declaration.depthBias, declaration.casterBias]).toEqual([0, 0.005]);
  });

  it('flattens no caster in a gl_compatibility project, whatever its pancake size (edge case)', () => {
    // `rasterizer_scene_gles3.cpp:1550` writes `pancake_shadows`, which `scene.glsl` never reads.
    const declaration = directionalShadowDeclaration(
      { shadow_enabled: true, directional_shadow_pancake_size: 20 },
      'gl_compatibility',
      2
    );
    expect(declaration.flattensNearCasters).toBe(false);
  });

  it('flattens no caster for a pancake size of zero (edge case)', () => {
    expect(declared({ shadow_enabled: true, directional_shadow_pancake_size: 0 }).flattensNearCasters).toBe(
      false
    );
  });
});
