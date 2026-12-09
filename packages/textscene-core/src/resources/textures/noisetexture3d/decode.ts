/**
 * NoiseTexture3D decode through the shared value decoders, with defaults from
 * `noise_texture_3d.h:52-58`. The `noise` and `color_ramp` refs stay raw, and
 * `resolveNoiseTexture.ts` resolves them against the owning file's table.
 */

import { boolOr, settableFloatOr, settableIntOr } from '../../../parser/valueParsers';
import { noiseRefsOf } from '../noiseSources';
import type { NoiseTexture3DData } from './types';
import {
  NOISE_TEXTURE_3D_BLEND_SKIRT_RANGE,
  NOISE_TEXTURE_3D_DEFAULT_SIZE,
  NOISE_TEXTURE_3D_DEFAULT_BLEND_SKIRT,
  NOISE_TEXTURE_3D_SIZE_RANGE,
} from '../../../godot/scene/noiseTexture.js';

export function decodeNoiseTexture3D(properties: Record<string, string>): NoiseTexture3DData {
  return {
    width: settableIntOr(
      properties.width,
      NOISE_TEXTURE_3D_DEFAULT_SIZE,
      NOISE_TEXTURE_3D_SIZE_RANGE,
      'NoiseTexture3D width'
    ),
    height: settableIntOr(
      properties.height,
      NOISE_TEXTURE_3D_DEFAULT_SIZE,
      NOISE_TEXTURE_3D_SIZE_RANGE,
      'NoiseTexture3D height'
    ),
    depth: settableIntOr(
      properties.depth,
      NOISE_TEXTURE_3D_DEFAULT_SIZE,
      NOISE_TEXTURE_3D_SIZE_RANGE,
      'NoiseTexture3D depth'
    ),
    invert: boolOr(properties.invert, false, 'NoiseTexture3D invert'),
    normalize: boolOr(properties.normalize, true, 'NoiseTexture3D normalize'),
    seamless: boolOr(properties.seamless, false, 'NoiseTexture3D seamless'),
    seamlessBlendSkirt: settableFloatOr(
      properties.seamless_blend_skirt,
      NOISE_TEXTURE_3D_DEFAULT_BLEND_SKIRT,
      NOISE_TEXTURE_3D_BLEND_SKIRT_RANGE,
      'NoiseTexture3D seamless_blend_skirt'
    ),
    ...noiseRefsOf(properties),
  };
}
