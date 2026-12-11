import { useMemo } from 'react';
import type { BaseMaterialProperties } from '../../../../resources/materials/material/types';
import type { ScopedReference } from '../../../../resources/reading';
import {
  materialFor2dProperties,
  spriteTransparency,
} from '../../../../godot/rendering/materials/materialFor2d';
import { BillboardMode } from '../../../../godot/rendering/materials/billboardMode';
import type { SpriteBase3DProperties } from './types';

const NO_TEXTURE: Readonly<Record<string, ScopedReference>> = {};

/** The sprite's own material (`sprite_3d.cpp:280-299`), kept across edits of fields it does not read. */
export function useSpriteMaterial(
  properties: SpriteBase3DProperties,
  textureRepeat: boolean
): BaseMaterialProperties {
  const {
    shaded,
    alpha_cut,
    transparent,
    double_sided,
    billboard,
    no_depth_test,
    fixed_size,
    texture_filter,
    alpha_antialiasing_mode,
    alpha_scissor_threshold,
    alpha_hash_scale,
    alpha_antialiasing_edge,
  } = properties;
  return useMemo(
    () => ({
      materialClass: 'StandardMaterial3D',
      address: null,
      properties: {
        ...materialFor2dProperties({
          shaded,
          transparency: spriteTransparency(alpha_cut, transparent),
          doubleSided: double_sided !== false,
          billboard: billboard === BillboardMode.BILLBOARD_ENABLED,
          billboardY: billboard === BillboardMode.BILLBOARD_FIXED_Y,
          msdf: false,
          noDepth: no_depth_test,
          fixedSize: fixed_size,
          filter: texture_filter,
          alphaAntialiasing: alpha_antialiasing_mode,
          textureRepeat,
        }),
        alpha_scissor_threshold: String(alpha_scissor_threshold),
        alpha_hash_scale: String(alpha_hash_scale),
        alpha_antialiasing_edge: String(alpha_antialiasing_edge),
      },
      resources: NO_TEXTURE,
    }),
    [
      shaded,
      alpha_cut,
      transparent,
      double_sided,
      billboard,
      no_depth_test,
      fixed_size,
      texture_filter,
      alpha_antialiasing_mode,
      alpha_scissor_threshold,
      alpha_hash_scale,
      alpha_antialiasing_edge,
      textureRepeat,
    ]
  );
}
