/** The bits of a scene template's first packed constant (`scene_forward_clustered_inc.glsl:81-123`). */
export const PackedSpecialisationBit = {
  /** `use_directional_soft_shadows` (`:89-91`). */
  USE_DIRECTIONAL_SOFT_SHADOWS: 1 << 3,
  /** `decal_use_mipmaps` (`:93-95`). */
  DECAL_USE_MIPMAPS: 1 << 4,
  /** `use_depth_fog` (`:101-103`). */
  USE_DEPTH_FOG: 1 << 6,
  /** `use_lightmap_bicubic_filter` (`:105-107`). */
  USE_LIGHTMAP_BICUBIC_FILTER: 1 << 7,
} as const;
