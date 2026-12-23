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

export function initialPositionFunction(key: ParticleProcessKey): string {
  const { emissionShape } = key;
  let code = '';
  code += 'vec3 calculate_initial_position(inout DisplayParameters params, inout uint alt_seed) {\n';
  code += '\tfloat pi = 3.14159;\n';
  code += '\tvec3 pos = vec3(0.0);\n';
  code += '\t{ // Emission shape.\n';
  if (emissionShape === EmissionShape.POINT) {
    code += '\t \tpos = vec3(0.0);\n';
  }
  if (emissionShape === EmissionShape.SPHERE) {
    code += '\t\tfloat s = rand_from_seed(alt_seed) * 2.0 - 1.0;\n';
    code += '\t\tfloat t = rand_from_seed(alt_seed) * 2.0 * pi;\n';
    code += '\t\tfloat p = rand_from_seed(alt_seed);\n';
    code += '\t\tfloat radius = emission_sphere_radius * sqrt(1.0 - s * s);\n';
    code +=
      '\t\tpos = mix(vec3(0.0, 0.0, 0.0), vec3(radius * cos(t), radius * sin(t), emission_sphere_radius * s), p);\n';
  }

  if (emissionShape === EmissionShape.SPHERE_SURFACE) {
    code += '\t\tfloat s = rand_from_seed(alt_seed) * 2.0 - 1.0;\n';
    code += '\t\tfloat t = rand_from_seed(alt_seed) * 2.0 * pi;\n';
    code += '\t\tfloat radius = emission_sphere_radius * sqrt(1.0 - s * s);\n';
    code += '\t\tpos = vec3(radius * cos(t), radius * sin(t), emission_sphere_radius * s);\n';
  }
  if (emissionShape === EmissionShape.BOX) {
    code +=
      '\t\tpos = vec3(rand_from_seed(alt_seed) * 2.0 - 1.0, rand_from_seed(alt_seed) * 2.0 - 1.0, rand_from_seed(alt_seed) * 2.0 - 1.0) * emission_box_extents;\n';
  }
  if (emissionShape === EmissionShape.POINTS || emissionShape === EmissionShape.DIRECTED_POINTS) {
    code +=
      '\t\tint point = min(emission_texture_point_count - 1, int(params.emission_texture_position * float(emission_texture_point_count)));\n';
    code += '\t\tivec2 emission_tex_size = textureSize(emission_texture_points, 0);\n';
    code += '\t\tivec2 emission_tex_ofs = ivec2(point % emission_tex_size.x, point / emission_tex_size.x);\n';
    code += '\t\tpos = texelFetch(emission_texture_points, emission_tex_ofs, 0).xyz;\n';
  }
  if (emissionShape === EmissionShape.RING) {
    code += '\t\tfloat radius_clamped = max(0.001, emission_ring_radius);\n';
    code +=
      '\t\tfloat top_radius = max(radius_clamped - tan(radians(90.0 - emission_ring_cone_angle)) * emission_ring_height, 0.0);\n';
    code += '\t\tfloat y_pos = rand_from_seed(alt_seed);\n';
    code += '\t\tfloat skew = max(min(radius_clamped, top_radius) / max(radius_clamped, top_radius), 0.5);\n';
    code += '\t\ty_pos = radius_clamped < top_radius ? pow(y_pos, skew) : 1.0 - pow(y_pos, skew);\n';
    code += '\t\tfloat ring_spawn_angle = rand_from_seed(alt_seed) * 2.0 * pi;\n';
    code +=
      '\t\tfloat ring_random_radius = sqrt(rand_from_seed(alt_seed) * (radius_clamped * radius_clamped - emission_ring_inner_radius * emission_ring_inner_radius) + emission_ring_inner_radius * emission_ring_inner_radius);\n';
    code +=
      '\t\tring_random_radius = mix(ring_random_radius, ring_random_radius * (top_radius / radius_clamped), y_pos);\n';
    code +=
      '\t\tvec3 axis = emission_ring_axis == vec3(0.0) ? vec3(0.0, 0.0, 1.0) : normalize(emission_ring_axis);\n';
    code += '\t\tvec3 ortho_axis = vec3(0.0);\n';
    code += '\t\tif (abs(axis) == vec3(1.0, 0.0, 0.0)) {\n';
    code += '\t\t\tortho_axis = cross(axis, vec3(0.0, 1.0, 0.0));\n';
    code += '\t\t} else {\n';
    code += ' \t\t\tortho_axis = cross(axis, vec3(1.0, 0.0, 0.0));\n';
    code += '\t\t}\n';
    code += '\t\tortho_axis = normalize(ortho_axis);\n';
    code += '\t\tfloat s = sin(ring_spawn_angle);\n';
    code += '\t\tfloat c = cos(ring_spawn_angle);\n';
    code += '\t\tfloat oc = 1.0 - c;\n';
    code += '\t\tortho_axis = mat3(\n';
    code +=
      '\t\t\tvec3(c + axis.x * axis.x * oc, axis.x * axis.y * oc - axis.z * s, axis.x * axis.z *oc + axis.y * s),\n';
    code +=
      '\t\t\tvec3(axis.x * axis.y * oc + s * axis.z, c + axis.y * axis.y * oc, axis.y * axis.z * oc - axis.x * s),\n';
    code +=
      '\t\t\tvec3(axis.z * axis.x * oc - axis.y * s, axis.z * axis.y * oc + axis.x * s, c + axis.z * axis.z * oc)\n';
    code += '\t\t\t) * ortho_axis;\n';
    code += '\t\tortho_axis = normalize(ortho_axis);\n';
    code +=
      '\t\tpos = ortho_axis * ring_random_radius + (y_pos * emission_ring_height - emission_ring_height / 2.0) * axis;\n';
  }
  code += '\t}\n';
  code += '\treturn pos * emission_shape_scale + emission_shape_offset;\n';
  code += '}\n\n';
  return code;
}
