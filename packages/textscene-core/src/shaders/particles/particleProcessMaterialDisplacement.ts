/**
 * Portions ported from Godot Engine, used under the MIT licence:
 *
 *   Copyright (c) 2014-present Godot Engine contributors (see AUTHORS.md).
 *   Copyright (c) 2007-2014 Juan Linietsky, Ariel Manzur.
 *
 * See THIRD-PARTY-NOTICES.md.
 */

import type { ParticleProcessKey } from './particleProcessMaterialKey.js';

function orbitDisplacementFunction(key: ParticleProcessKey): string {
  const { textures, flags, orbitCurveClass } = key;
  let code = '';
  if (textures.has('orbit_velocity_curve') || flags.disableZ) {
    code +=
      'vec3 process_orbit_displacement(DynamicsParameters param, float lifetime, inout uint alt_seed, mat4 transform, mat4 emission_transform, float delta, float total_lifetime) {\n';
    code += '\tif (abs(param.orbit_velocity) < 0.01 || delta < 0.001) {\n';
    code += '\t\treturn vec3(0.0);\n';
    code += '\t}\n';
    code += '\tvec3 displacement = vec3(0.0);\n';
    code += '\tfloat pi = 3.14159;\n';
    if (flags.disableZ) {
      code += '\tfloat orbit_amount = param.orbit_velocity;\n';
      if (textures.has('orbit_velocity_curve')) {
        if (orbitCurveClass === 'CurveTexture') {
          code += '\torbit_amount *= texture(orbit_velocity_curve, vec2(lifetime)).r;\n';
        } else {
          code += '\torbit_amount *= texture(orbit_velocity_curve, vec2(lifetime)).b;\n';
        }
      }
      code += '\tif (orbit_amount != 0.0) {\n';
      code += '\t\tvec3 pos = transform[3].xyz;\n';
      code += '\t\tvec3 org = emission_transform[3].xyz;\n';
      code += '\t\tvec3 diff = pos - org;\n';
      code += '\t\tfloat ang = orbit_amount * pi * 2.0 * delta;\n';
      code += '\t\tmat2 rot = mat2(vec2(cos(ang), -sin(ang)), vec2(sin(ang), cos(ang)));\n';
      code += '\t\tdisplacement.xy -= diff.xy;\n';
      code += '\t\tdisplacement.xy += rot * diff.xy;\n';
      code += '\t}\n';
    } else {
      code += '\tvec3 orbit_velocities = vec3(param.orbit_velocity);\n';
      code += '\torbit_velocities *= texture(orbit_velocity_curve, vec2(lifetime)).rgb;\n';
      code += '\torbit_velocities *= pi * 2.0;\n';
      code += '\torbit_velocities *= delta; // We wanna process those by the delta angle.\n\n';

      code += '\t// X axis.\n';
      code += '\tvec3 local_pos = (inverse(emission_transform) * transform[3]).xyz;\n';
      code += '\tlocal_pos -= velocity_pivot;\n';
      code += '\tlocal_pos.x = 0.0;\n';
      code += '\tmat3 x_rotation_mat = mat3(\n';
      code += '\t\tvec3(1.0, 0.0, 0.0),\n';
      code += '\t\tvec3(0.0, cos(orbit_velocities.x), sin(orbit_velocities.x)),\n';
      code += '\t\tvec3(0.0, -sin(orbit_velocities.x), cos(orbit_velocities.x))\n';
      code += '\t);\n';
      code += '\tvec3 new_pos = x_rotation_mat * local_pos;\n';
      code += '\tdisplacement = new_pos - local_pos;\n\n';

      code += '\t// Y axis.\n';
      code += '\tlocal_pos = (inverse(emission_transform) * transform[3]).xyz;\n';
      code += '\tlocal_pos -= velocity_pivot;\n';
      code += '\tlocal_pos.y = 0.0;\n';
      code += '\tmat3 y_rotation_mat = mat3(\n';
      code += '\t\tvec3(cos(orbit_velocities.y), 0.0, -sin(orbit_velocities.y)),\n';
      code += '\t\tvec3(0.0, 1.0, 0.0),\n';
      code += '\t\tvec3(sin(orbit_velocities.y), 0.0, cos(orbit_velocities.y))\n';
      code += '\t);\n';
      code += '\tnew_pos = y_rotation_mat * local_pos;\n';
      code += '\tdisplacement += new_pos - local_pos;\n\n';

      code += '\t// Z axis.\n';
      code += '\tlocal_pos = (inverse(emission_transform) * transform[3]).xyz;\n';
      code += '\tlocal_pos -= velocity_pivot;\n';
      code += '\tlocal_pos.z = 0.0;\n';
      code += '\tmat3 z_rotation_mat = mat3(\n';
      code += '\t\tvec3(cos(orbit_velocities.z), sin(orbit_velocities.z), 0.0),\n';
      code += '\t\tvec3(-sin(orbit_velocities.z), cos(orbit_velocities.z), 0.0),\n';
      code += '\t\tvec3(0.0, 0.0, 1.0)\n';
      code += '\t);\n';
      code += '\tnew_pos = z_rotation_mat * local_pos;\n';
      code += '\tdisplacement += new_pos - local_pos;\n\n';
    }
    code += '\treturn (emission_transform * vec4(displacement / delta, 0.0)).xyz;\n';
    code += '}\n\n';
  }
  return code;
}

function spreadFunction(key: ParticleProcessKey): string {
  const { flags } = key;
  let code = '';
  code += 'vec3 get_random_direction_from_spread(inout uint alt_seed, float spread_angle) {\n';
  code += '\tfloat pi = 3.14159;\n';
  code += '\tfloat degree_to_rad = pi / 180.0;\n';
  code += '\tfloat spread_rad = spread_angle * degree_to_rad;\n';
  if (flags.disableZ) {
    code += '\tfloat angle1_rad = rand_from_seed_m1_p1(alt_seed) * spread_rad;\n';
    code +=
      '\tangle1_rad += direction.x != 0.0 ? atan(direction.y, direction.x) : sign(direction.y) * (pi / 2.0);\n';
    code += '\tvec3 spread_direction = vec3(cos(angle1_rad), sin(angle1_rad), 0.0);\n';
    code += '\treturn spread_direction;\n';
  } else {
    code += '\tfloat angle1_rad = rand_from_seed_m1_p1(alt_seed) * spread_rad;\n';
    code += '\tfloat angle2_rad = rand_from_seed_m1_p1(alt_seed) * spread_rad * (1.0 - flatness);\n';
    code += '\tvec3 direction_xz = vec3(sin(angle1_rad), 0.0, cos(angle1_rad));\n';
    code += '\tvec3 direction_yz = vec3(0.0, sin(angle2_rad), cos(angle2_rad));\n';
    code +=
      '\tdirection_yz.z = direction_yz.z / max(0.0001, sqrt(abs(direction_yz.z))); // Better uniform distribution.\n';
    code +=
      '\tvec3 spread_direction = vec3(direction_xz.x * direction_yz.z, direction_yz.y, direction_xz.z * direction_yz.z);\n';
    code += '\tvec3 direction_nrm = length(direction) > 0.0 ? normalize(direction) : vec3(0.0, 0.0, 1.0);\n';
    code += '\t// Rotate spread to direction.\n';
    code += '\tvec3 binormal = cross(vec3(0.0, 1.0, 0.0), direction_nrm);\n';
    code += '\tif (length(binormal) < 0.0001) {\n';
    code += '\t\t// Direction is parallel to Y. Choose Z as the binormal.\n';
    code += '\t\tbinormal = vec3(0.0, 0.0, 1.0);\n';
    code += '\t}\n';
    code += '\tbinormal = normalize(binormal);\n';
    code += '\tvec3 normal = cross(binormal, direction_nrm);\n';
    code +=
      '\tspread_direction = binormal * spread_direction.x + normal * spread_direction.y + direction_nrm * spread_direction.z;\n';
    code += '\treturn normalize(spread_direction);\n';
  }
  code += '}\n\n';
  return code;
}

function radialDisplacementFunction(key: ParticleProcessKey): string {
  const { textures } = key;
  let code = '';
  code +=
    'vec3 process_radial_displacement(DynamicsParameters param, float lifetime, inout uint alt_seed, mat4 transform, mat4 emission_transform, float delta) {\n';
  code += '\tvec3 radial_displacement = vec3(0.0);\n';
  code += '\tif (delta < 0.001) {\n';
  code += '\t\treturn radial_displacement;\n';
  code += '\t}\n';
  code += '\tfloat radial_displacement_multiplier = 1.0;\n';
  if (textures.has('radial_velocity_curve')) {
    code += '\tradial_displacement_multiplier = texture(radial_velocity_curve, vec2(lifetime)).r;\n';
  }
  code += '\tvec3 global_pivot = (emission_transform * vec4(velocity_pivot, 1.0)).xyz;\n';
  code += '\tif (length(transform[3].xyz - global_pivot) > 0.01) {\n';
  code +=
    '\t\tradial_displacement = normalize(transform[3].xyz - global_pivot) * radial_displacement_multiplier * param.radial_velocity;\n';
  code += '\t} else {\n';
  code +=
    '\t\tradial_displacement = get_random_direction_from_spread(alt_seed, 360.0) * param.radial_velocity;\n';
  code += '\t}\n';
  code += '\tif (radial_displacement_multiplier * param.radial_velocity < 0.0) {\n';
  code += '\t\t// Prevent inwards velocity to flicker once the point is reached.\n';
  code +=
    '\t\tradial_displacement = normalize(radial_displacement) * min(abs(radial_displacement_multiplier * param.radial_velocity), length(transform[3].xyz - global_pivot) / delta);\n';
  code += '\t}\n';
  code += '\treturn radial_displacement;\n';
  code += '}\n\n';
  return code;
}

function directionalDisplacementFunction(key: ParticleProcessKey): string {
  const { textures } = key;
  let code = '';
  if (textures.has('directional_velocity_curve')) {
    code +=
      'vec3 process_directional_displacement(DynamicsParameters param, float lifetime_percent, mat4 transform, mat4 emission_transform) {\n';
    code +=
      '\tvec3 displacement = texture(directional_velocity_curve, vec2(lifetime_percent)).xyz * param.directional_velocity;\n';
    code += '\treturn displacement;\n';
    code += '}\n\n';
  }
  return code;
}

function physicalParametersFunction(key: ParticleProcessKey): string {
  const { textures } = key;
  let code = '';
  code += 'void process_physical_parameters(inout PhysicalParameters params, float lifetime_percent) {\n';
  if (textures.has('linear_accel_curve')) {
    code += '\tparams.linear_accel *= texture(linear_accel_texture, vec2(lifetime_percent)).r;\n';
  }
  if (textures.has('radial_accel_curve')) {
    code += '\tparams.radial_accel *= texture(radial_accel_texture, vec2(lifetime_percent)).r;\n';
  }
  if (textures.has('tangential_accel_curve')) {
    code += '\tparams.tangent_accel *= texture(tangent_accel_texture, vec2(lifetime_percent)).r;\n';
  }
  if (textures.has('damping_curve')) {
    code += '\tparams.damping *= texture(damping_texture, vec2(lifetime_percent)).r;\n';
  }
  code += '}\n\n';
  return code;
}

export function displacementFunctions(key: ParticleProcessKey): string {
  return (
    orbitDisplacementFunction(key) +
    spreadFunction(key) +
    radialDisplacementFunction(key) +
    directionalDisplacementFunction(key) +
    physicalParametersFunction(key)
  );
}
