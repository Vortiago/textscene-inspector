import { describe, expect, it } from 'vitest';
import type { EnumValue } from '../classdb/enumNames';
import { ShadowQualityLevel } from './lights/softShadowKernel';
import {
  RASTERIZER_SCENE_GLES3_DIRECTIONAL_PASS_FLAGS as FLAGS,
  softShadowFilterFlagOf,
} from './rasterizerSceneGles3';

describe('softShadowFilterFlagOf', () => {
  it.each([
    [ShadowQualityLevel.HARD, 0],
    [ShadowQualityLevel.SOFT_VERY_LOW, 0],
    [ShadowQualityLevel.SOFT_LOW, FLAGS.SHADOW_MODE_PCF_5],
    [ShadowQualityLevel.SOFT_MEDIUM, FLAGS.SHADOW_MODE_PCF_5],
    [ShadowQualityLevel.SOFT_HIGH, FLAGS.SHADOW_MODE_PCF_13],
    [ShadowQualityLevel.SOFT_ULTRA, FLAGS.SHADOW_MODE_PCF_13],
  ])('gives quality %i the filter flag %i (rasterizer_scene_gles3.cpp:3521-3525)', (level, flag) => {
    expect(softShadowFilterFlagOf(level)).toBe(flag);
  });

  it('gives a level past Soft Ultra the 13-tap filter, as the setter stores any level (edge case)', () => {
    // rasterizer_scene_gles3.cpp:1219-1221
    const pastUltra = (ShadowQualityLevel.SOFT_ULTRA + 1) as EnumValue<typeof ShadowQualityLevel>;
    expect(softShadowFilterFlagOf(pastUltra)).toBe(FLAGS.SHADOW_MODE_PCF_13);
  });
});
