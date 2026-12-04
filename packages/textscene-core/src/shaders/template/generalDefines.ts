import { GODOT_SCENE_SHADING, type SceneShading } from '../../godot/rendering/sceneShading.js';
import { godotTemplateOf } from './loweredTemplates.js';

const defines = (...entries: readonly string[]) => entries.map((entry) => `\n#define ${entry}\n`).join('');

/** `renderer_scene_render.h:48`, and `sky.cpp:707` with `rasterizer_scene_gles3.cpp:4426`. */
const MAX_DIRECTIONAL_LIGHTS = 8;
const SKY_DIRECTIONAL_LIGHTS = 4;

/** `rendering/reflections/sky_reflections/roughness_layers` is 8, so the last LOD is 7. */
const MAX_ROUGHNESS_LOD = '7.0';

/** `SDFGI::LIGHTPROBE_OCT_SIZE`, `CASCADE_SIZE / PROBE_DIVISOR` and `SH_SIZE` (`gi.h:554-560`). */
const OCT_SIZE = 6;
const OCCLUSION_SIZE = 128 / 16;
const SH_SIZE = 16;

/** `rendering/limits/opengl/max_renderable_lights` and the per-object limit (rendering_server.cpp:3840). */
const MAX_RENDERABLE_LIGHTS = 32;
const MAX_LIGHTS_PER_OBJECT = 8;

/** The project settings a scene template builds with, as Godot adds them to its general defines. */
const sceneShadingEntries = ({ isVertexShadingForced, hasSpecularOcclusion }: SceneShading) => [
  ...(isVertexShadingForced ? ['USE_VERTEX_LIGHTING'] : []),
  ...(hasSpecularOcclusion ? [] : ['SPECULAR_OCCLUSION_DISABLED']),
];

/** The forward renderers' lightmaps and material set (`render_forward_clustered.h:66-72`). */
const forwardDefines = (shading: SceneShading, ...extra: readonly string[]) =>
  defines(
    `MAX_ROUGHNESS_LOD ${MAX_ROUGHNESS_LOD}`,
    ...extra,
    `MAX_DIRECTIONAL_LIGHT_DATA_STRUCTS ${MAX_DIRECTIONAL_LIGHTS}`,
    ...sceneShadingEntries(shading),
    'MAX_LIGHTMAP_TEXTURES 8',
    'MAX_LIGHTMAPS 8',
    'MATERIAL_UNIFORM_SET 3'
  );

/** The scene templates, whose general defines carry the project's shading settings. */
const SCENE_DEFINES: Readonly<Record<string, (shading: SceneShading) => string>> = {
  // render_forward_clustered.cpp:4998-5030, render_forward_mobile.cpp:3434-3466 and sky.cpp:698.
  'forward_clustered/scene_forward_clustered.glsl': (shading) =>
    forwardDefines(shading, 'USE_RADIANCE_OCTMAP_ARRAY', `SDFGI_OCT_SIZE ${OCT_SIZE}`),
  'forward_mobile/scene_forward_mobile.glsl': (shading) => forwardDefines(shading),
  // rasterizer_scene_gles3.cpp:4440-4450.
  'gles3/scene.glsl': (shading) =>
    '#define MAX_GLOBAL_SHADER_UNIFORMS 256\n' +
    defines(
      `MAX_LIGHT_DATA_STRUCTS ${MAX_RENDERABLE_LIGHTS}`,
      `MAX_DIRECTIONAL_LIGHT_DATA_STRUCTS ${MAX_DIRECTIONAL_LIGHTS}`,
      `MAX_FORWARD_LIGHTS ${MAX_LIGHTS_PER_OBJECT}u`,
      `MAX_ROUGHNESS_LOD ${MAX_ROUGHNESS_LOD}`,
      ...sceneShadingEntries(shading)
    ),
};

const CLASS_DEFINES: Readonly<Record<string, string>> = {
  // sky.cpp:714-715, sky.h:58.
  'environment/sky.glsl': defines(
    `MAX_DIRECTIONAL_LIGHT_DATA_STRUCTS ${SKY_DIRECTIONAL_LIGHTS}`,
    'SAMPLERS_BINDING_FIRST_INDEX 4'
  ),
  // fog.cpp:218 and fog.cpp:303-304, fog.h:77.
  'environment/volumetric_fog.glsl': '#define SAMPLERS_BINDING_FIRST_INDEX 3\n',
  'environment/volumetric_fog_process.glsl': defines(
    `MAX_DIRECTIONAL_LIGHT_DATA_STRUCTS ${MAX_DIRECTIONAL_LIGHTS}`,
    `MAX_SKY_LOD ${MAX_ROUGHNESS_LOD}`
  ),
  // gi.cpp:3445, 3502, 3512, 3526-3527, 3573, 3630 and 3639, gi.h:218.
  'environment/voxel_gi.glsl': defines('MAX_LIGHTS 32'),
  'environment/voxel_gi_debug.glsl': defines('MAX_LIGHTS 32'),
  'environment/sdfgi_preprocess.glsl': defines(`OCCLUSION_SIZE ${OCCLUSION_SIZE}`),
  'environment/sdfgi_direct_light.glsl': defines(`OCT_SIZE ${OCT_SIZE}`),
  'environment/sdfgi_integrate.glsl': defines(`OCT_SIZE ${OCT_SIZE}`, `SH_SIZE ${SH_SIZE}`),
  'environment/gi.glsl': defines(`SDFGI_OCT_SIZE ${OCT_SIZE}`),
  'environment/sdfgi_debug.glsl': defines(`OCT_SIZE ${OCT_SIZE}`),
  'environment/sdfgi_debug_probes.glsl': defines(`OCT_SIZE ${OCT_SIZE}`),
  // particles_storage.cpp:57 and 171, particles_storage.h:62.
  'particles.glsl': '#define SAMPLERS_BINDING_FIRST_INDEX 3\n',
  'particles_copy.glsl': defines('USERDATA_COUNT 1'),
  // renderer_canvas_render_rd.cpp:1743-1744, renderer_canvas_render_rd.h:51 and 108.
  'canvas.glsl': '#define MAX_LIGHTS 256\n\n#define SAMPLERS_BINDING_FIRST_INDEX 10\n',
  // copy_effects.cpp:179-181, 246-248 and 285-286.
  'effects/octmap_downsampler.glsl': defines('OCTMAP_FORMAT rgba16f'),
  'effects/octmap_filter.glsl': defines('OCTMAP_FORMAT rgba16f'),
  'effects/octmap_roughness.glsl': defines('OCTMAP_FORMAT rgba16f'),
  // rasterizer_scene_gles3.cpp:4507-4510.
  'gles3/sky.glsl':
    '#define MAX_GLOBAL_SHADER_UNIFORMS 256\n' +
    defines(`MAX_DIRECTIONAL_LIGHT_DATA_STRUCTS ${SKY_DIRECTIONAL_LIGHTS}`),
};

/** The general defines `file`'s shader class builds with, `initialize`'s `p_general_defines`. */
export function generalDefinesOf(file: string, sceneShading = GODOT_SCENE_SHADING): string {
  const godotFile = godotTemplateOf(file);
  return SCENE_DEFINES[godotFile]?.(sceneShading) ?? CLASS_DEFINES[godotFile] ?? '';
}
