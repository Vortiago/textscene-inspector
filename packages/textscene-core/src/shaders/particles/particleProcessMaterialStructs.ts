/**
 * Portions ported from Godot Engine, used under the MIT licence:
 *
 *   Copyright (c) 2014-present Godot Engine contributors (see AUTHORS.md).
 *   Copyright (c) 2007-2014 Juan Linietsky, Ariel Manzur.
 *
 * See THIRD-PARTY-NOTICES.md.
 */

import type { ParticleProcessKey } from './particleProcessMaterialKey.js';
import { EmissionShape } from '../../godot/scene/particles3d.js';

export function structDeclarations(key: ParticleProcessKey): string {
  const { turbulenceEnabled } = key;
  let code = '';
  code += 'struct DisplayParameters {\n';
  code += '\tvec3 scale;\n';
  code += '\tfloat hue_rotation;\n';
  code += '\tfloat animation_speed;\n';
  code += '\tfloat animation_offset;\n';
  code += '\tfloat lifetime;\n';
  code += '\tvec4 color;\n';
  code += '\tfloat emission_texture_position;\n';
  code += '};\n\n';

  code += 'struct DynamicsParameters {\n';
  code += '\tfloat angle;\n';
  code += '\tfloat angular_velocity;\n';
  code += '\tfloat initial_velocity_multiplier;\n';
  code += '\tfloat directional_velocity;\n';
  code += '\tfloat radial_velocity;\n';
  code += '\tfloat orbit_velocity;\n';
  if (turbulenceEnabled) {
    code += '\tfloat turb_influence;\n';
  }
  code += '};\n\n';

  code += 'struct PhysicalParameters {\n';
  code += '\tfloat linear_accel;\n';
  code += '\tfloat radial_accel;\n';
  code += '\tfloat tangent_accel;\n';
  code += '\tfloat damping;\n';
  code += '};\n\n';
  return code;
}

export function initialParameterFunctions(key: ParticleProcessKey): string {
  const { textures, emissionShape, hasEmissionColor, turbulenceEnabled } = key;
  let code = '';
  code += 'void calculate_initial_physical_params(inout PhysicalParameters params, inout uint alt_seed) {\n';
  code += '\tparams.linear_accel = mix(linear_accel_min, linear_accel_max, rand_from_seed(alt_seed));\n';
  code += '\tparams.radial_accel = mix(radial_accel_min, radial_accel_max, rand_from_seed(alt_seed));\n';
  code += '\tparams.tangent_accel = mix(tangent_accel_min, tangent_accel_max, rand_from_seed(alt_seed));\n';
  code += '\tparams.damping = mix(damping_min, damping_max, rand_from_seed(alt_seed));\n';
  code += '}\n\n';

  code += 'void calculate_initial_dynamics_params(inout DynamicsParameters params, inout uint alt_seed) {\n';
  code += '\t// -------------------- DO NOT REORDER OPERATIONS, IT BREAKS VISUAL COMPATIBILITY\n';
  code += '\t// -------------------- ADD NEW OPERATIONS AT THE BOTTOM\n';
  code += '\tparams.angle = mix(initial_angle_min, initial_angle_max, rand_from_seed(alt_seed));\n';
  code +=
    '\tparams.angular_velocity = mix(angular_velocity_min, angular_velocity_max, rand_from_seed(alt_seed));\n';
  code +=
    '\tparams.initial_velocity_multiplier = mix(initial_linear_velocity_min, initial_linear_velocity_max, rand_from_seed(alt_seed));\n';
  code +=
    '\tparams.directional_velocity = mix(directional_velocity_min, directional_velocity_max, rand_from_seed(alt_seed));\n';
  code +=
    '\tparams.radial_velocity = mix(radial_velocity_min, radial_velocity_max, rand_from_seed(alt_seed));\n';
  code +=
    '\tparams.orbit_velocity = mix(orbit_velocity_min, orbit_velocity_max, rand_from_seed(alt_seed));\n';
  if (turbulenceEnabled) {
    code +=
      '\tparams.turb_influence = mix(turbulence_influence_min, turbulence_influence_max, rand_from_seed(alt_seed));\n';
  }
  code += '}\n\n';

  code += 'void calculate_initial_display_params(inout DisplayParameters params, inout uint alt_seed) {\n';
  code += '\t// -------------------- DO NOT REORDER OPERATIONS, IT BREAKS VISUAL COMPATIBILITY\n';
  code += '\t// -------------------- ADD NEW OPERATIONS AT THE BOTTOM\n';
  code += '\tfloat pi = 3.14159;\n';
  code += '\tparams.scale = vec3(mix(scale_min, scale_max, rand_from_seed(alt_seed)));\n';
  code += '\tparams.scale = sign(params.scale) * max(abs(params.scale), 0.001);\n';
  code +=
    '\tparams.hue_rotation = pi * 2.0 * mix(hue_variation_min, hue_variation_max, rand_from_seed(alt_seed));\n';
  code += '\tparams.animation_speed = mix(anim_speed_min, anim_speed_max, rand_from_seed(alt_seed));\n';
  code += '\tparams.animation_offset = mix(anim_offset_min, anim_offset_max, rand_from_seed(alt_seed));\n';
  code += '\tparams.lifetime = (1.0 - lifetime_randomness * rand_from_seed(alt_seed));\n';
  code += '\tparams.color = color_value;\n';
  if (textures.has('color_initial_ramp')) {
    code += '\tparams.color *= texture(color_initial_ramp, vec2(rand_from_seed(alt_seed)));\n';
  }
  if (emissionShape === EmissionShape.POINTS || emissionShape === EmissionShape.DIRECTED_POINTS) {
    code += '\tparams.emission_texture_position = rand_from_seed(alt_seed);\n';

    if (hasEmissionColor) {
      code +=
        '\tint point = min(emission_texture_point_count - 1, int(params.emission_texture_position * float(emission_texture_point_count)));\n';
      code += '\tivec2 emission_tex_size = textureSize(emission_texture_points, 0);\n';
      code += '\tivec2 emission_tex_ofs = ivec2(point % emission_tex_size.x, point / emission_tex_size.x);\n';
      code += '\tparams.color *= texelFetch(emission_texture_color, emission_tex_ofs, 0);\n';
    }
  }
  code += '}\n\n';
  return code;
}

export function displayParameterFunction(key: ParticleProcessKey): string {
  const { textures } = key;
  let code = '';
  code += 'void process_display_param(inout DisplayParameters parameters, float lifetime) {\n';
  code += '\t// Compile-time add textures.\n';
  if (textures.has('scale_curve')) {
    code += '\tparameters.scale *= texture(scale_curve, vec2(lifetime)).rgb;\n';
  }
  if (textures.has('hue_variation_curve')) {
    code += '\tparameters.hue_rotation *= texture(hue_rot_curve, vec2(lifetime)).r;\n';
  }
  if (textures.has('anim_offset_curve')) {
    code += '\tparameters.animation_offset += texture(animation_offset_curve, vec2(lifetime)).r;\n';
  }
  if (textures.has('anim_speed_curve')) {
    code += '\tparameters.animation_speed *= texture(animation_speed_curve, vec2(lifetime)).r;\n';
  }
  if (textures.has('color_ramp')) {
    code += '\tparameters.color *= texture(color_ramp, vec2(lifetime));\n';
  }
  if (textures.has('alpha_curve')) {
    code += '\tparameters.color.a *= texture(alpha_curve, vec2(lifetime)).r;\n';
  }
  code += '\tparameters.color = rotate_hue(parameters.color, parameters.hue_rotation);\n';
  if (textures.has('emission_curve')) {
    code += '\tparameters.color.rgb *= 1.0 + texture(emission_curve, vec2(lifetime)).r;\n';
  }
  code += '}\n\n';
  return code;
}
