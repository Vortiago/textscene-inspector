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

function startHead(): string {
  let code = '';
  code += 'void start() {\n';
  code += '\tuint base_number = NUMBER;\n';
  code += '\tuint alt_seed = hash(base_number + uint(1) + RANDOM_SEED);\n';
  code += '\tDisplayParameters params;\n';
  code += '\tcalculate_initial_display_params(params, alt_seed);\n';
  code += '\t// Reset alt seed?\n';
  code += '\t//alt_seed = hash(base_number + uint(1) + RANDOM_SEED);\n';
  code += '\tDynamicsParameters dynamic_params;\n';
  code += '\tcalculate_initial_dynamics_params(dynamic_params, alt_seed);\n';
  code += '\tPhysicalParameters physics_params;\n';
  code += '\tcalculate_initial_physical_params(physics_params, alt_seed);\n';
  code += '\tprocess_display_param(params, 0.0);\n';
  code += '\tif (rand_from_seed(alt_seed) > AMOUNT_RATIO) {\n';
  code += '\t\tACTIVE = false;\n';
  code += '\t}\n\n';

  code += '\tif (RESTART_CUSTOM) {\n';
  code += '\t\tCUSTOM = vec4(0.0);\n';
  code += '\t\tCUSTOM.w = params.lifetime;\n';
  code += '\t\tCUSTOM.x = dynamic_params.angle;\n';
  code += '\t}\n';
  code += '\tif (RESTART_COLOR) {\n';
  code += '\t\tCOLOR = params.color;\n';
  code += '\t}\n';
  code += '\tif (RESTART_ROT_SCALE) {\n';
  code += '\t\tTRANSFORM[0].xyz = vec3(1.0, 0.0, 0.0);\n';
  code += '\t\tTRANSFORM[1].xyz = vec3(0.0, 1.0, 0.0);\n';
  code += '\t\tTRANSFORM[2].xyz = vec3(0.0, 0.0, 1.0);\n';
  code += '\t}\n';
  return code;
}

function startPosition(key: ParticleProcessKey): string {
  const { turbulenceEnabled } = key;
  let code = '';
  code += '\tif (RESTART_POSITION) {\n';
  code += '\t\tTRANSFORM[3].xyz = calculate_initial_position(params, alt_seed);\n';
  if (turbulenceEnabled) {
    code +=
      '\t\tfloat initial_turbulence_displacement = mix(turbulence_initial_displacement_min, turbulence_initial_displacement_max, rand_from_seed(alt_seed));\n';
    code += '\t\tvec3 noise_direction = get_noise_direction(TRANSFORM[3].xyz);\n';
    code += '\t\tTRANSFORM[3].xyz += noise_direction * initial_turbulence_displacement;\n';
  }
  code += '\t\tTRANSFORM = EMISSION_TRANSFORM * TRANSFORM;\n';
  code += '\t}\n';
  return code;
}

function startVelocity(key: ParticleProcessKey): string {
  const { flags, emissionShape } = key;
  let code = '';
  code += '\tif (RESTART_VELOCITY) {\n';
  code +=
    '\t\tVELOCITY = get_random_direction_from_spread(alt_seed, spread) * dynamic_params.initial_velocity_multiplier;\n';
  if (emissionShape === EmissionShape.DIRECTED_POINTS) {
    code +=
      '\t\tint point = min(emission_texture_point_count - 1, int(params.emission_texture_position * float(emission_texture_point_count)));\n';
    code += '\t\tivec2 emission_tex_size = textureSize(emission_texture_points, 0);\n';
    code += '\t\tivec2 emission_tex_ofs = ivec2(point % emission_tex_size.x, point / emission_tex_size.x);\n';
    if (flags.disableZ) {
      code += '\t\t{\n';
      code += '\t\t\tmat2 rotm;\n';
      code += '\t\t\trotm[0] = texelFetch(emission_texture_normal, emission_tex_ofs, 0).xy;\n';
      code += '\t\t\trotm[1] = rotm[0].yx * vec2(1.0, -1.0);\n';
      code += '\t\t\tVELOCITY.xy = rotm * VELOCITY.xy;\n';
      code += '\t\t}\n';
    } else {
      code += '\t\t{\n';
      code += '\t\t\tvec3 normal = texelFetch(emission_texture_normal, emission_tex_ofs, 0).xyz;\n';
      code += '\t\t\tvec3 v0 = abs(normal.z) < 0.999 ? vec3(0.0, 0.0, 1.0) : vec3(0.0, 1.0, 0.0);\n';
      code += '\t\t\tvec3 tangent = normalize(cross(v0, normal));\n';
      code += '\t\t\tvec3 bitangent = normalize(cross(tangent, normal));\n';
      code += '\t\t\tVELOCITY = mat3(tangent, bitangent, normal) * VELOCITY;\n';
      code += '\t\t}\n';
    }
  }
  code += '\t}\n\n';
  return code;
}

function startTail(key: ParticleProcessKey): string {
  const { flags } = key;
  let code = '';
  code += '\tprocess_display_param(params, 0.0);\n\n';
  code += '\tVELOCITY = (EMISSION_TRANSFORM * vec4(VELOCITY, 0.0)).xyz;\n';
  code += '\tVELOCITY += EMITTER_VELOCITY * inherit_emitter_velocity_ratio;\n';
  if (flags.disableZ) {
    code += '\tVELOCITY.z = 0.0;\n';
    code += '\tTRANSFORM[3].z = 0.0;\n';
  }
  code += '}\n\n';
  return code;
}

export function startFunction(key: ParticleProcessKey): string {
  return startHead() + startPosition(key) + startVelocity(key) + startTail(key);
}
