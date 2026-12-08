/** `max_lightmap_captures` (`render_forward_clustered.cpp:5025`). */
export const MAX_LIGHTMAP_CAPTURES = 2048;

/** The best fit normals table, in texels per side (`render_forward_clustered.cpp:5058-5064`). */
export const BEST_FIT_NORMALS_SIZE = 1024;

/** `MAX_LIGHTMAPS` (`render_forward_clustered.h:72`). */
export const MAX_LIGHTMAPS = 8;

/** `Lightmap` in std140 words (`scene_forward_clustered_inc.glsl:221-226`). */
export const LIGHTMAP_DATA_WORDS = 16;

/** `INSTANCE_FLAGS_USE_*` (`scene_forward_clustered_inc.glsl`). */
export const INSTANCE_FLAGS_USE_LIGHTMAP_CAPTURE = 1 << 7;

/** `InstanceData` in std430 words (`render_forward_clustered.h:328-338`). */
export const INSTANCE_DATA_WORDS = 44;

/** `INSTANCE_FLAGS_NON_UNIFORM_SCALE` (`scene_forward_clustered_inc.glsl:175`). */
export const INSTANCE_FLAGS_NON_UNIFORM_SCALE = 1 << 4;

/** `SCREEN_SPACE_EFFECTS_FLAGS_USE_SSAO` and `_USE_SSR` (`scene_forward_clustered_inc.glsl:188-191`). */
export const SCREEN_SPACE_EFFECTS_FLAGS_USE_SSAO = 1 << 0;
export const SCREEN_SPACE_EFFECTS_FLAGS_USE_SSR = 1 << 2;

/** Each flag that keeps a surface off the shared depth material (`scene_shader_forward_clustered.h:295`). */
export const DEPTH_MATERIAL_EXCLUDED_FLAGS = [
  'uses_particle_trails',
  'writes_modelview_or_projection',
  'uses_vertex',
  'uses_position',
  'uses_discard',
  'uses_depth_prepass_alpha',
  'uses_alpha_clip',
  'uses_alpha_antialiasing',
  'cull_not_back',
  'uses_point_size',
  'uses_world_coordinates',
  'wireframe',
  'uses_z_clip_scale',
  'stencil_enabled',
] as const;
