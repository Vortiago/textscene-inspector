import type { EnumValue } from '../classdb/enumNames.js';
import { ShadowQualityLevel } from './lights/softShadowKernel.js';

/** rasterizer_scene_gles3.cpp:3482-3526 */
export const RASTERIZER_SCENE_GLES3_DIRECTIONAL_PASS_FLAGS: Readonly<Record<string, number>> = {
  USE_ADDITIVE_LIGHTING: 1,
  LIGHT_USE_PSSM2: 2,
  LIGHT_USE_PSSM4: 4,
  LIGHT_USE_PSSM_BLEND: 8,
  SHADOW_MODE_PCF_5: 16,
  SHADOW_MODE_PCF_13: 32,
};

/**
 * rasterizer_scene_gles3.cpp:3521-3525
 * @perFrame
 */
export function softShadowFilterFlagOf(level: EnumValue<typeof ShadowQualityLevel>): number {
  if (level >= ShadowQualityLevel.SOFT_HIGH)
    return RASTERIZER_SCENE_GLES3_DIRECTIONAL_PASS_FLAGS.SHADOW_MODE_PCF_13!;
  return level >= ShadowQualityLevel.SOFT_LOW
    ? RASTERIZER_SCENE_GLES3_DIRECTIONAL_PASS_FLAGS.SHADOW_MODE_PCF_5!
    : 0;
}

/** `mode_color_instancing` and `mode_depth_instancing` add it to their variants (`scene.glsl:5-7`). */
export const SCENE_GLES3_INSTANCING_DEFINES = '\n#define USE_INSTANCING\n';
