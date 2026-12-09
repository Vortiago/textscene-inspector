/** Godot 4.6.3's Environment glow settings, as a scene file writes them. */

import { enumNamesByValue } from '../../classdb/enumNames.js';

/** `Environment.GlowBlendMode` (`scene/resources/environment.h:83-88`). */
export const GlowBlendMode = {
  ADDITIVE: 0,
  SCREEN: 1,
  SOFTLIGHT: 2,
  REPLACE: 3,
  MIX: 4,
} as const;

/**
 * `rendering/environment/glow/upscale_mode`: how the composite reads each glow level
 * (`rendering_server.cpp:3809`, whose default is Bicubic).
 */
export const GlowUpscaleMode = {
  LINEAR: 0,
  BICUBIC: 1,
} as const;

/** Each blend mode's name by the integer a `.tscn` stores, as a validator names it. */
export const GLOW_BLEND_MODE_NAMES = enumNamesByValue(GlowBlendMode);

/** The pyramid renders down to the coarsest level above this weight (`renderer_scene_render_rd.cpp:587`). */
export const GLOW_PYRAMID_LEVEL_CUTOFF = 0.01;

/** The composite skips a level at or below this weight (`tonemap.glsl:380`). */
export const GLOW_GATHER_LEVEL_CUTOFF = 0.0001;

/** The map is skipped at or below this strength (`tonemap.glsl:885`). */
export const GLOW_MAP_EPSILON = 0.001;

/** The five weights of `MODE_GLOW`'s gaussian: the centre, then each step out (`copy.glsl:116`). */
export const GLOW_GAUSSIAN_KERNEL = [0.2024, 0.179, 0.124, 0.0672, 0.0285];

/** The luma weights of the firefly tonemap, as GLSL (`copy.glsl:110`). */
export const GLOW_FIREFLY_LUMA_WEIGHTS_GLSL = 'vec3(0.299, 0.587, 0.114)';
