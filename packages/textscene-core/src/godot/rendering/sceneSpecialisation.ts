/** The bits of a scene template's first packed constant (`scene_forward_clustered_inc.glsl:81-123`). */
export const PackedSpecialisationBit = {
  /** `use_light_projector` (`:81-83`). */
  USE_LIGHT_PROJECTOR: 1 << 1,
  /** `use_light_soft_shadows` (`:85-87`). */
  USE_LIGHT_SOFT_SHADOWS: 1 << 2,
  /** `use_directional_soft_shadows` (`:89-91`). */
  USE_DIRECTIONAL_SOFT_SHADOWS: 1 << 3,
  /** `decal_use_mipmaps` (`:93-95`). */
  DECAL_USE_MIPMAPS: 1 << 4,
  /** `projector_use_mipmaps` (`:97-99`). */
  PROJECTOR_USE_MIPMAPS: 1 << 5,
  /** `use_depth_fog` (`:101-103`). */
  USE_DEPTH_FOG: 1 << 6,
  /** `use_lightmap_bicubic_filter` (`:105-107`). */
  USE_LIGHTMAP_BICUBIC_FILTER: 1 << 7,
} as const;

/** The bits of a scene template's second packed constant (`scene_forward_clustered_inc.glsl:125-139`). */
export const PackedSpecialisation1Bit = {
  /** `multimesh` (`:125-127`). */
  MULTIMESH: 1 << 0,
  /** `multimesh_format_2d` (`:129-131`). */
  MULTIMESH_FORMAT_2D: 1 << 1,
  /** `multimesh_has_color` (`:133-135`). */
  MULTIMESH_HAS_COLOR: 1 << 2,
  /** `multimesh_has_custom_data` (`:137-139`). */
  MULTIMESH_HAS_CUSTOM_DATA: 1 << 3,
  /** `cluster_has_area_light` (4.7.2 `:145-147`). */
  CLUSTER_HAS_AREA_LIGHT: 1 << 5,
} as const;
