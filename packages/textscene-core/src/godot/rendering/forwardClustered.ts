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

/** `INSTANCE_FLAGS_NON_UNIFORM_SCALE` (`scene_forward_clustered_inc.glsl:175`). */
export const INSTANCE_FLAGS_NON_UNIFORM_SCALE = 1 << 4;

/** `INSTANCE_FLAGS_PARTICLES` and the trail steps' byte (`scene_forward_clustered_inc.glsl:182-186`). */
export const INSTANCE_FLAGS_PARTICLES = 1 << 11;
export const INSTANCE_FLAGS_PARTICLE_TRAIL_SHIFT = 16;

/** `SCREEN_SPACE_EFFECTS_FLAGS_*` (`scene_forward_clustered_inc.glsl:188-191`). */
export const SCREEN_SPACE_EFFECTS_FLAGS_USE_SSAO = 1 << 0;
export const SCREEN_SPACE_EFFECTS_FLAGS_USE_SSIL = 1 << 1;
export const SCREEN_SPACE_EFFECTS_FLAGS_USE_SSR = 1 << 2;
export const SCREEN_SPACE_EFFECTS_FLAGS_RESOLVE_SSR = 1 << 3;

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

type DepthMaterialExcludedFlag = (typeof DEPTH_MATERIAL_EXCLUDED_FLAGS)[number];

/** The render mode behind each flag that one sets (`scene_shader_forward_clustered.cpp:119-128`). */
export const SCENE_SHADER_FORWARD_CLUSTERED_MODE_FLAGS: Readonly<Record<string, DepthMaterialExcludedFlag>> =
  {
    particle_trails: 'uses_particle_trails',
    depth_prepass_alpha: 'uses_depth_prepass_alpha',
    world_vertex_coords: 'uses_world_coordinates',
    wireframe: 'wireframe',
  };

/** The built-in whose write sets each flag (`scene_shader_forward_clustered.cpp:148-152`). */
export const SCENE_SHADER_FORWARD_CLUSTERED_WRITE_FLAGS: Readonly<Record<string, DepthMaterialExcludedFlag>> =
  {
    MODELVIEW_MATRIX: 'writes_modelview_or_projection',
    PROJECTION_MATRIX: 'writes_modelview_or_projection',
    VERTEX: 'uses_vertex',
    POSITION: 'uses_position',
    Z_CLIP_SCALE: 'uses_z_clip_scale',
  };

// render_forward_clustered.cpp:1589-1650, 2086-2150
export const FIRST_OPAQUE_STEP = {
  backBufferReads: 0,
  depthPrepass: 1,
  screenSpaceEffects: 2,
  volumetricFog: 3,
} as const;
export type FirstOpaqueStep = (typeof FIRST_OPAQUE_STEP)[keyof typeof FIRST_OPAQUE_STEP];

/** The steps that end the opaque pass, in Godot's order (`render_forward_clustered.cpp:2298-2345`). */
export const LAST_OPAQUE_STEP = {
  subsurfaceScattering: 0,
  backBufferCopy: 1,
  colourDepthRestore: 2,
} as const;
export type LastOpaqueStep = (typeof LAST_OPAQUE_STEP)[keyof typeof LAST_OPAQUE_STEP];
