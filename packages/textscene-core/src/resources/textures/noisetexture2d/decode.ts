/**
 * NoiseTexture2D decode through the shared value decoders, with defaults from
 * `noise_texture_2d.h:47-62`. The `noise` and `color_ramp` refs stay raw, and
 * `resolveNoiseTexture.ts` resolves them against the owning file's table.
 */

import { noiseRefsOf } from '../noiseSources';
import { boolOr, floatOr, settableFloatOr, settableIntOr } from '../../../parser/valueParsers';
import type { NoiseTexture2DData } from './types';
import {
  NOISE_TEXTURE_2D_BLEND_SKIRT_RANGE,
  NOISE_TEXTURE_2D_DEFAULT_SIZE,
  NOISE_TEXTURE_2D_DEFAULT_BLEND_SKIRT,
  NOISE_TEXTURE_2D_SIZE_RANGE,
} from '../../../godot/scene/noiseTexture.js';

export function decodeNoiseTexture2D(properties: Record<string, string>): NoiseTexture2DData {
  return {
    width: settableIntOr(
      properties.width,
      NOISE_TEXTURE_2D_DEFAULT_SIZE,
      NOISE_TEXTURE_2D_SIZE_RANGE,
      'NoiseTexture2D width'
    ),
    height: settableIntOr(
      properties.height,
      NOISE_TEXTURE_2D_DEFAULT_SIZE,
      NOISE_TEXTURE_2D_SIZE_RANGE,
      'NoiseTexture2D height'
    ),
    invert: boolOr(properties.invert, false, 'NoiseTexture2D invert'),
    normalize: boolOr(properties.normalize, true, 'NoiseTexture2D normalize'),
    seamless: boolOr(properties.seamless, false, 'NoiseTexture2D seamless'),
    seamlessBlendSkirt: settableFloatOr(
      properties.seamless_blend_skirt,
      NOISE_TEXTURE_2D_DEFAULT_BLEND_SKIRT,
      NOISE_TEXTURE_2D_BLEND_SKIRT_RANGE,
      'NoiseTexture2D seamless_blend_skirt'
    ),
    asNormalMap: boolOr(properties.as_normal_map, false, 'NoiseTexture2D as_normal_map'),
    bumpStrength: floatOr(properties.bump_strength, 8, 'NoiseTexture2D bump_strength'),
    generateMipmaps: boolOr(properties.generate_mipmaps, true, 'NoiseTexture2D generate_mipmaps'),
    ...noiseRefsOf(properties),
  };
}
