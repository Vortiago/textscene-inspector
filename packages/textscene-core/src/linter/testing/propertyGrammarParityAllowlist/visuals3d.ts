/**
 * The 3D visuals with their own surface-level asymmetries, the undrawn
 * GeometryInstance3D leaves, and the concrete lights.
 */

import { PARTICLE_PARAM_KEYS } from './particleParamKeys.js';
import type { AsymmetryEntry } from './types.js';

export const visuals3dAsymmetries: Readonly<Record<string, AsymmetryEntry>> = {
  ReflectionProbe: {
    linterOnly: [
      // reflection_probe.cpp:90-92: the LOD threshold of the meshes the capture draws. The
      // previewer draws no mesh LODs, as with GeometryInstance3D.lod_bias.
      'mesh_lod_threshold',
    ],
    reason:
      'mesh_lod_threshold picks the mesh LOD a capture draws, and the previewer draws every mesh at full detail.',
  },

  VoxelGI: {
    linterOnly: [
      // voxel_gi.cpp:525-531: the exposure the bake runs at. The previewer runs no bake.
      'camera_attributes',
    ],
    renderGap: [
      // voxel_gi.cpp:269-279: the baked probe data the frame lights from. The previewer lights
      // nothing from it (renderIntent 'pending').
      'data',
    ],
    reason: 'VoxelGI is a gap: the gizmo reads size and subdiv, and the bake and its data are not drawn.',
  },

  LightmapGI: {
    linterOnly: [
      // Bake inputs: `LightmapGI::bake` reads them, and the frame reads only the bake in
      // `light_data` (lightmap_gi.cpp:1507-1567).
      'bias',
      'bounce_indirect_energy',
      'bounces',
      'camera_attributes',
      'denoiser_range',
      'denoiser_strength',
      'directional',
      'environment_custom_color',
      'environment_custom_energy',
      'environment_custom_sky',
      'environment_mode',
      'generate_probes_subdiv',
      'interior',
      'max_texture_size',
      'quality',
      'supersampling',
      'supersampling_factor',
      'texel_scale',
      'use_denoiser',
      'use_texture_for_bounces',
    ],
    reason:
      'Every LightmapGI key but light_data and shadowmask_mode is a bake input, which the drawn frame never reads.',
  },

  OccluderInstance3D: {
    linterOnly: [
      // Bake inputs: `OccluderInstance3D::bake_scene` reads them (occluder_instance_3d.cpp:744-747),
      // and the frame reads only the occluder it holds.
      'bake_mask',
      'bake_simplification_distance',
    ],
    reason: 'Only occluder is read: it gives the selection box. The bake inputs are never drawn.',
  },

  MeshInstance3D: {
    parserOnly: [
      // Deprecated: `scene/3d/visual_instance_3d.cpp` binds `gi_lightmap_scale`
      // PROPERTY_USAGE_NONE, so Godot never writes it and it has no validator.
      // The parser reads it so an older hand-written scene still loads.
      'gi_lightmap_scale',
    ],
    linterOnly: [
      // A wildcard validator. The parser reads it in a loop over Object.keys,
      // which the properties.X scrape cannot see.
      'surface_material_override/*',
      // canvas_item.cpp's InstanceUniforms sibling for the 3D RS surface, as in
      // the inherited GeometryInstance3D entry.
      'instance_shader_parameters/*',
    ],
    renderGap: [
      // mesh_instance_3d.cpp:102-103: a morph-target weight Godot deforms the
      // mesh by. This previewer renders the rest pose.
      'blend_shapes/*',
    ],
    reason:
      'MeshInstance3D linter uses a wildcard pattern for surface_material_override/N and instance_shader_parameters/N; the parser reads the former via an Object.keys loop not captured by the scrape and has no rendering surface for the latter at all. blend_shapes/<name> is a real, unimplemented morph-target rendering gap.',
  },

  AnimatedSprite3D: {
    linterOnly: ['animation', 'frame', 'sprite_frames'],
    renderGap: ['autoplay', 'frame_progress', 'speed_scale'],
    reason:
      'Frame selection reads sprite_frames, animation and frame in file order, outside the parser. Playback properties have no effect on the still frame.',
  },

  CPUParticles3D: {
    linterOnly: PARTICLE_PARAM_KEYS,
    reason:
      'The parameter min, max and curve keys ARE read, through a table-driven `properties[`${prefix}_min`]` lookup the scrape cannot see.',
  },

  GPUParticles3D: {
    renderGap: ['draw_pass_1', 'draw_pass_2', 'draw_pass_3', 'draw_pass_4', 'interpolate', 'speed_scale'],
    reason:
      'GPUParticles3D draws one simulated pose, so the keys of the draw passes (read through a table-driven lookup) and interpolate are not read. Its parser reads the emitter keys, interp_to_end, the draw order, the alignment, the trail, visibility_aabb and process_material. speed_scale is not read: the settle of the engine runs at a speed scale of 1 (particles_storage.cpp:1555-1563).',
  },

  GPUParticlesCollisionSDF3D: {
    linterOnly: ['bake_mask', 'thickness'],
    reason:
      'Both shape the editor bake of the SDF texture (gpu_particles_collision_3d.cpp:149,480), which the previewer reads from the file the scene names.',
  },

  GPUParticlesCollisionHeightField3D: {
    linterOnly: ['follow_camera_enabled', 'update_mode'],
    reason:
      'Both act only in NOTIFICATION_INTERNAL_PROCESS (gpu_particles_collision_3d.cpp:667-700), after the settle, so a still frame is the same either way. Godot renders a follow_camera_enabled field that the camera is far from the same as one without it.',
  },

  // Lights: the shared validators and parseBaseLight* helpers are walked through
  // the Light3D entries in NODE_BASE_TYPES and BASE_TYPE_TO_PARSER_SUBPATH, and
  // base-level asymmetries sit on Light3D in baseTypes.ts.

  DirectionalLight3D: {
    reason:
      'No unique asymmetries; directional_* keys and sky_mode are symmetric and Light3D base keys are covered by the Light3D entry on both sides.',
  },

  OmniLight3D: {
    reason:
      'No unique asymmetries; omni_* keys are symmetric and Light3D base keys are covered by the Light3D entry on both sides.',
  },

  SpotLight3D: {
    reason:
      'No unique asymmetries; spot_* keys are symmetric and Light3D base keys are covered by the Light3D entry on both sides.',
  },

  AreaLight3D: {
    reason:
      'No unique asymmetries; area_* keys are symmetric and Light3D base keys are covered by the Light3D entry on both sides.',
  },
};
