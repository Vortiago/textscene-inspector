/**
 * Godot 4.6.3's screen-space indirect lighting, its ASSAO-shaped gather of the last frame's colour:
 * the project settings it reads and the constants its passes read. It shares the occlusion's
 * qualities, slices, blur and interleave modes and linear depth. Paths under `renderer_rd/` are in
 * `servers/rendering/renderer_rd/`.
 */

import {
  SSAO_QUALITY,
  ssaoBufferSizes,
  type BufferSize,
  type SsaoQuality,
} from './screenSpaceAmbientOcclusion.js';

/** The project settings that shape the indirect lighting of every Environment (`ss_effects.cpp:630-637`). */
export interface SsilProjectSettings {
  quality: SsaoQuality;
  isHalfSize: boolean;
  /** The share of the flexible taps an Ultra gather spends on average. */
  adaptiveTarget: number;
  blurPasses: number;
  /** The view depth, in metres, at which the lighting starts to fade out. */
  fadeoutFrom: number;
  /** The view depth, in metres, past which no lighting is left. */
  fadeoutTo: number;
}

/** Each setting's `GLOBAL_DEF` (`servers/rendering/rendering_server.cpp:3763-3768`). */
export const SSIL_PROJECT_DEFAULTS: SsilProjectSettings = {
  quality: SSAO_QUALITY.MEDIUM,
  isHalfSize: true,
  adaptiveTarget: 0.5,
  blurPasses: 4,
  fadeoutFrom: 50,
  fadeoutTo: 300,
};

/** The Environment's `ssil_*` defaults, past `ssil_enabled` (`scene/resources/environment.h:144-147`). */
export const SSIL_ENVIRONMENT_DEFAULTS = {
  radius: 5,
  intensity: 1,
  sharpness: 0.98,
  normalRejection: 1,
} as const;

/** The Environment's own SSIL settings the gather, the blur and the interleave read. */
export interface SsilEnvironment {
  radius: number;
  intensity: number;
  sharpness: number;
  normalRejection: number;
}

/** `allocate_last_frame_buffer`'s levels: six when the lighting reads it (`ss_effects.cpp:367-377`). */
export const SSIL_LAST_FRAME_MIPS = 6;

/** The gather's push constants (`ss_effects.cpp:776-811`), by Godot's names. */
export interface SsilGatherParameters {
  screen_size: [number, number];
  quality: number;
  half_screen_pixel_size: [number, number];
  half_screen_pixel_size_x025: [number, number];
  size_multiplier: number;
  NDC_to_view_mul: [number, number];
  NDC_to_view_add: [number, number];
  z_near: number;
  z_far: number;
  is_orthogonal: boolean;
  radius: number;
  intensity: number;
  fade_out_mul: number;
  fade_out_add: number;
  normal_rejection_amount: number;
  inv_radius_near_limit: number;
  neg_inv_radius: number;
  load_counter_avg_div: number;
  adaptive_sample_limit: number;
}

/** A projection, column-major as Godot's `Projection::columns` and three's `Matrix4.elements`. */
type Projection = ArrayLike<number>;

const column = (projection: Projection, i: number, j: number): number => projection[i * 4 + j]!;

/** The gather's push constants for `frame`, the internal size, seen through `projection`. */
export function ssilGatherParameters(
  ssil: SsilEnvironment,
  project: SsilProjectSettings,
  frame: BufferSize,
  projection: Projection
): SsilGatherParameters {
  const { quality, isHalfSize } = project;
  const texelScale = isHalfSize ? 4 : 2;
  const halfScreenPixelSize: [number, number] = [texelScale / frame.width, texelScale / frame.height];
  const tanHalfFovX = 1 / column(projection, 0, 0);
  const tanHalfFovY = 1 / column(projection, 1, 1);
  let radius = ssil.radius;
  let radiusNearLimit = ssil.radius * 1.2;
  if (quality <= SSAO_QUALITY.LOW) {
    radiusNearLimit *= 1.5;
    if (quality === SSAO_QUALITY.VERY_LOW) radius *= 0.8;
  }
  radiusNearLimit /= tanHalfFovY;
  const fadeRange = project.fadeoutTo - project.fadeoutFrom;
  const { half } = ssaoBufferSizes(frame, isHalfSize);
  return {
    screen_size: [frame.width, frame.height],
    quality: Math.max(0, quality - 1),
    half_screen_pixel_size: halfScreenPixelSize,
    half_screen_pixel_size_x025: [halfScreenPixelSize[0] * 0.75, halfScreenPixelSize[1] * 0.75],
    size_multiplier: isHalfSize ? 2 : 1,
    NDC_to_view_mul: [tanHalfFovX * 2, tanHalfFovY * -2],
    NDC_to_view_add: [-tanHalfFovX, tanHalfFovY],
    z_near: zNear(projection),
    z_far: zFar(projection),
    is_orthogonal: column(projection, 2, 3) === 0,
    radius,
    intensity: ssil.intensity * Math.PI,
    fade_out_mul: -1 / fadeRange,
    fade_out_add: project.fadeoutFrom / fadeRange + 1,
    normal_rejection_amount: ssil.normalRejection,
    inv_radius_near_limit: 1 / radiusNearLimit,
    neg_inv_radius: -1 / radius,
    load_counter_avg_div: 9 / (half.width * half.height * 255),
    adaptive_sample_limit: project.adaptiveTarget,
  };
}

/** `Projection::get_z_near` (`core/math/projection.cpp:411-416`). */
function zNear(projection: Projection): number {
  return (
    (column(projection, 3, 3) + column(projection, 3, 2)) /
    (column(projection, 2, 3) + column(projection, 2, 2))
  );
}

/** `Projection::get_z_far` (`core/math/projection.cpp:404-409`). */
function zFar(projection: Projection): number {
  return (
    (column(projection, 3, 3) - column(projection, 3, 2)) /
    (column(projection, 2, 3) - column(projection, 2, 2))
  );
}
