import { useMemo } from 'react';
import type { BaseMaterialProperties } from '../../../resources/materials/material/types';
import type { ScopedReference } from '../../../resources/reading';
import { labelTransparency, materialFor2dProperties } from '../../../godot/rendering/materials/materialFor2d';
import { BillboardMode } from '../../../godot/rendering/materials/billboardMode';
import type { Label3DProperties } from './types';

const NO_TEXTURE: Readonly<Record<string, ScopedReference>> = {};

/** The glyph surfaces' material (`label_3d.cpp:368-397`), kept across edits of fields it does not read. */
export function useGlyphMaterialProperties(properties: Label3DProperties): BaseMaterialProperties {
  const {
    shaded,
    alpha_cut,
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
          transparency: labelTransparency(alpha_cut),
          doubleSided: double_sided,
          billboard: billboard === BillboardMode.BILLBOARD_ENABLED,
          billboardY: billboard === BillboardMode.BILLBOARD_FIXED_Y,
          msdf: false,
          noDepth: no_depth_test,
          fixedSize: fixed_size,
          filter: texture_filter,
          alphaAntialiasing: alpha_antialiasing_mode,
          textureRepeat: false,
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
      double_sided,
      billboard,
      no_depth_test,
      fixed_size,
      texture_filter,
      alpha_antialiasing_mode,
      alpha_scissor_threshold,
      alpha_hash_scale,
      alpha_antialiasing_edge,
    ]
  );
}
