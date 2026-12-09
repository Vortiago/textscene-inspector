/**
 * How Godot's forward renderer sets up an omni or spot light's shadow: which lights the cull hands
 * the atlas, the depth range of the map, the two biases the lookup moves the receiver by, and its
 * soft shadow.
 */

import { SOFT_LOW_QUALITY_RADIUS } from './softShadowScale.js';

/** The near plane Godot renders an omni or spot shadow from (`renderer_scene_cull.cpp:2442`, `:2531`). */
const SHADOW_Z_NEAR = 0.025;

/**
 * The near plane of an omni or spot light's shadow camera: 0.025, or the range when it is shorter
 * (`servers/rendering/renderer_scene_cull.cpp:2442`, `:2531`).
 */
export function positionalShadowNear(range: number): number {
  return Math.min(SHADOW_Z_NEAR, range);
}

/**
 * The normal bias the shader reads: `shadow_normal_bias` times ten texels of the light's slot
 * (`light_storage.cpp:967-968`, the texel from `light_storage.h:699-717`). It has no unit: the omni
 * lookup adds it to a unit direction, the spot lookup scales it by the distance to the light.
 * @perFrame
 */
export function positionalShadowNormalBias(normalBias: number, slotSize: number): number {
  return (normalBias * 10) / slotSize;
}

/**
 * A spot light's depth bias: `shadow_bias / 100` (`light_storage.cpp:971`) times
 * `soft_shadow_scale`, which only the spot branch applies (`:1024`). The lookup adds it to the
 * reversed clip depth before the perspective divide (`scene_forward_lights_inc.glsl:786-787`).
 */
export function spotShadowDepthBias(shadowBias: number, softShadowScale: number): number {
  return (shadowBias / 100) * softShadowScale;
}

/** The lookup's soft shadow: the penumbra's `size`, zero for PCF, and the kernel's `scale`. */
export interface PositionalSoftShadow {
  size: number;
  scale: number;
}

/**
 * A light with a `light_size` and a `shadow_blur` searches for blockers and spreads its penumbra
 * over its size. Any other light filters at `shadow_blur` times the quality radius
 * (`light_storage.cpp:986-999`, `:1015-1022`, 4.7.2 `:1199-1210` for an area light).
 */
export function positionalSoftShadow(lightSize: number, shadowBlur: number): PositionalSoftShadow {
  if (lightSize > 0 && shadowBlur > 0) return { size: lightSize, scale: shadowBlur };
  return { size: 0, scale: shadowBlur * SOFT_LOW_QUALITY_RADIUS };
}

/** The box a light's volume fills in its own space, its corners at `min` and `max`. */
interface LightBounds {
  min: readonly [number, number, number];
  max: readonly [number, number, number];
}

/**
 * The box the cull tests against the camera frustum to decide whether a light takes part in the
 * render (`light_storage.cpp:428-455`, `renderer_scene_cull.cpp:2853-2856`): a cube of the range
 * around an omni light, and a spot light's cone along its -Z, or the cube once the cone opens wider
 * than a hemisphere. `spotAngle` is in radians, the form the light holds after Godot's
 * `deg_to_rad` (`light_storage.cpp:435`), and is null for an omni light.
 * @perFrame
 */
export function positionalLightBounds(range: number, spotAngle: number | null): LightBounds {
  if (spotAngle === null || spotAngle > Math.PI * 0.5) {
    return { min: [-range, -range, -range], max: [range, range, range] };
  }
  const size = Math.sin(spotAngle) * range;
  return { min: [-size, -size, -range], max: [size, size, 0] };
}

/** The first paraboloid looks down the light's -Z, and the second down its +Z (`cube_to_dp.glsl`). */
export const OMNI_SHADOW_PARABOLOID_SIGNS = [-1, 1] as const;

/** `dual_paraboloid_side` of each Dual Paraboloid pass (`render_forward_clustered.cpp:2707`, `:2769`). */
export const DUAL_PARABOLOID_SIDES = [1, -1] as const;

/**
 * For each Dual Paraboloid pass, the planes in the light's space that hold its casters, each as
 * `[x, y, z, reach]`: a caster is inside where the normal's dot product is at most `reach` times the
 * light's range (`renderer_scene_cull.cpp:2376-2384`).
 */
export const DUAL_PARABOLOID_CULL_PLANES = [cullPlanesFacing(-1), cullPlanesFacing(1)] as const;

function cullPlanesFacing(z: number): readonly (readonly [number, number, number, number])[] {
  const diagonal = Math.SQRT1_2;
  return [
    [0, 0, z, 1],
    [diagonal, 0, z * diagonal, 1],
    [-diagonal, 0, z * diagonal, 1],
    [0, diagonal, z * diagonal, 1],
    [0, -diagonal, z * diagonal, 1],
    [0, 0, -z, 0],
  ];
}
