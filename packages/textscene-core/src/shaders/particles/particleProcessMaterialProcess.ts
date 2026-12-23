/**
 * Portions ported from Godot Engine, used under the MIT licence:
 *
 *   Copyright (c) 2014-present Godot Engine contributors (see AUTHORS.md).
 *   Copyright (c) 2007-2014 Juan Linietsky, Ariel Manzur.
 *
 * See THIRD-PARTY-NOTICES.md.
 */

import type { ParticleProcessKey } from './particleProcessMaterialKey.js';

function processHead(key: ParticleProcessKey): string {
  const { subEmitter } = key;
  let code = '';
  code += 'void process() {\n';
  code += '\tuint base_number = NUMBER;\n';
  code += '\t//if (repeatable) {\n';
  code += '\t//\tbase_number = INDEX;\n';
  code += '\t//}\n';
  code += '\tuint alt_seed = hash(base_number + uint(1) + RANDOM_SEED);\n';
  code += '\tDisplayParameters params;\n';
  code += '\tcalculate_initial_display_params(params, alt_seed);\n';
  code += '\tDynamicsParameters dynamic_params;\n';
  code += '\tcalculate_initial_dynamics_params(dynamic_params, alt_seed);\n';
  code += '\tPhysicalParameters physics_params;\n';
  code += '\tcalculate_initial_physical_params(physics_params, alt_seed);\n\n';

  code += '\tfloat pi = 3.14159;\n';
  code += '\tfloat degree_to_rad = pi / 180.0;\n\n';

  if (subEmitter === 'AT_START') {
    code += '\tbool just_spawned = CUSTOM.y == 0.0;\n';
  }

  code += '\tCUSTOM.y += DELTA / LIFETIME;\n';
  code += '\tCUSTOM.y = mix(CUSTOM.y, 1.0, INTERPOLATE_TO_END);\n';
  code += '\tfloat lifetime_percent = CUSTOM.y / params.lifetime;\n';
  code += '\tif (CUSTOM.y > CUSTOM.w) {\n';
  code += '\t\tACTIVE = false;\n';
  code += '\t}\n\n';
  return code;
}

function controlledDisplacement(key: ParticleProcessKey): string {
  const { textures, flags } = key;
  let code = '';
  code += '\t// Calculate all velocity.\n';
  code += '\tvec3 controlled_displacement = vec3(0.0);\n';
  if (textures.has('orbit_velocity_curve') || flags.disableZ) {
    code +=
      '\tcontrolled_displacement += process_orbit_displacement(dynamic_params, lifetime_percent, alt_seed, TRANSFORM, EMISSION_TRANSFORM, DELTA, params.lifetime * LIFETIME);\n';
  }
  code +=
    '\tcontrolled_displacement += process_radial_displacement(dynamic_params, lifetime_percent, alt_seed, TRANSFORM, EMISSION_TRANSFORM, DELTA);\n';
  if (textures.has('directional_velocity_curve')) {
    code +=
      '\tcontrolled_displacement += process_directional_displacement(dynamic_params, lifetime_percent, TRANSFORM, EMISSION_TRANSFORM);\n';
  }
  code += '\n';
  return code;
}

function forces(key: ParticleProcessKey): string {
  const { flags, isAttractorEnabled } = key;
  let code = '';
  code += '\tprocess_physical_parameters(physics_params, lifetime_percent);\n';
  code += '\tvec3 force;\n';
  code += '\t{\n';
  code += '\t\t// Copied from previous version.\n';
  code += '\t\tvec3 pos = TRANSFORM[3].xyz;\n';
  code += '\t\tforce = gravity;\n';
  code += '\t\t// Apply linear acceleration.\n';
  code +=
    '\t\tforce += length(VELOCITY) > 0.0 ? normalize(VELOCITY) * physics_params.linear_accel : vec3(0.0);\n';
  code += '\t\t// Apply radial acceleration.\n';
  code += '\t\tvec3 org = EMISSION_TRANSFORM[3].xyz;\n';
  code += '\t\tvec3 diff = pos - org;\n';
  code += '\t\tforce += length(diff) > 0.0 ? normalize(diff) * physics_params.radial_accel : vec3(0.0);\n';
  code += '\t\t// Apply tangential acceleration.\n';
  code += '\t\tfloat tangent_accel_val = physics_params.tangent_accel;\n';
  if (flags.disableZ) {
    code +=
      '\t\tforce += length(diff.yx) > 0.0 ? vec3(normalize(diff.yx * vec2(-1.0, 1.0)), 0.0) * tangent_accel_val : vec3(0.0);\n';
  } else {
    code += '\t\tvec3 crossDiff = cross(normalize(diff), normalize(gravity));\n';
    code += '\t\tforce += length(crossDiff) > 0.0 ? normalize(crossDiff) * tangent_accel_val : vec3(0.0);\n';
  }
  if (isAttractorEnabled) {
    code += '\t\tforce += ATTRACTOR_FORCE;\n';
  }
  if (flags.disableZ) {
    code += '\t\tforce.z = 0.0;\n';
  }
  code += '\t\t// Apply attractor forces.\n';
  code += '\t\tVELOCITY += force * DELTA;\n';
  code += '\t}\n';
  return code;
}

function damping(key: ParticleProcessKey): string {
  const { flags } = key;
  let code = '';
  code += '\t{\n';
  code += '\t\t// Copied from previous version.\n';
  code += '\t\tif (physics_params.damping > 0.0) {\n';
  code += '\t\t\tfloat v = length(VELOCITY);\n';
  if (!flags.dampingAsFriction) {
    code += '\t\t\tv -= physics_params.damping * DELTA;\n';
  } else {
    code += '\t\t\tif (v > 0.001) {\n';
    code += '\t\t\t\t// Realistic friction formula. We assume the mass of a particle to be 0.05 kg.\n';
    code += '\t\t\t\tfloat damp = v * v * physics_params.damping * 0.05 * DELTA;\n';
    code += '\t\t\t\tv -= damp;\n';
    code += '\t\t\t}\n';
  }
  code += '\t\t\tif (v < 0.0) {\n';
  code += '\t\t\t\tVELOCITY = vec3(0.0);\n';
  code += '\t\t\t} else {\n';
  code += '\t\t\t\tVELOCITY = normalize(VELOCITY) * v;\n';
  code += '\t\t\t}\n';
  code += '\t\t}\n';
  code += '\t}\n\n';
  return code;
}

function collisionResponse(key: ParticleProcessKey): string {
  const { collision } = key;
  let code = '';
  if (collision === 'RIGID') {
    code += '\tif (COLLIDED) {\n';
    code += '\t\tfloat collision_response = dot(COLLISION_NORMAL, VELOCITY);\n';
    code +=
      '\t\tfloat slide_to_bounce_trigger = step(2.0 / clamp(collision_bounce + 1.0, 1.0, 2.0), abs(collision_response));\n';
    code += '\t\tTRANSFORM[3].xyz += COLLISION_NORMAL * COLLISION_DEPTH;\n';
    code += '\t\t// Remove all components of VELOCITY that are not tangential to COLLISION_NORMAL.\n';
    code += '\t\tVELOCITY -= COLLISION_NORMAL * collision_response;\n';
    code +=
      '\t\t// Apply friction only to VELOCITY across the surface (effectively decouples friction and bounce behavior).\n';
    code += '\t\tVELOCITY = mix(VELOCITY, vec3(0.0), clamp(collision_friction, 0.0, 1.0));\n';
    code += '\t\t// Add bounce velocity to VELOCITY.\n';
    code +=
      '\t\tVELOCITY -= COLLISION_NORMAL * collision_response * (collision_bounce * slide_to_bounce_trigger);\n';
    code += '\t}\n\n';
  } else if (collision === 'HIDE_ON_CONTACT') {
    code += '\tif (COLLIDED) {\n';
    code += '\t\tACTIVE = false;\n';
    code += '\t}\n\n';
  }
  return code;
}

function turbulence(key: ParticleProcessKey): string {
  const { textures, turbulenceEnabled, collision } = key;
  let code = '';
  code += '\t// Turbulence before limiting.\n';
  if (turbulenceEnabled) {
    if (textures.has('turbulence_influence_over_life')) {
      code +=
        '\tfloat turbulence_influence = textureLod(turbulence_influence_over_life, vec2(lifetime_percent, 0.0), 0.0).r;\n';
    } else {
      code += '\tfloat turbulence_influence = 1.0;\n';
    }
    code += '\n';
    code += '\tvec3 noise_direction = get_noise_direction(TRANSFORM[3].xyz);\n';

    if (collision === 'RIGID') {
      code += '\tif (!COLLIDED) {\n';
    } else {
      code += '\t{\n';
    }
    code += '\t\tfloat vel_mag = length(VELOCITY);\n';
    code +=
      '\t\tfloat vel_infl = clamp(dynamic_params.turb_influence * turbulence_influence, 0.0, 1.0) * (DELTA <= 0.0 ? 0.0 : 1.0);\n';
    code +=
      '\t\tVELOCITY = mix(VELOCITY, normalize(noise_direction) * vel_mag * (1.0 + (1.0 - vel_infl) * 0.2), vel_infl);\n';
    code += '\t\tvel_mag = length(controlled_displacement);\n';
    code +=
      '\t\tcontrolled_displacement = mix(controlled_displacement, normalize(noise_direction) * vel_mag * (1.0 + (1.0 - vel_infl) * 0.2), vel_infl);\n';
    code += '\t}\n';
  }
  code += '\tvec3 final_velocity = controlled_displacement + VELOCITY;\n\n';
  return code;
}

function velocityLimit(key: ParticleProcessKey): string {
  const { textures, flags } = key;
  let code = '';
  if (textures.has('velocity_limit_curve')) {
    code += '\t// Limit velocity.\n';
    code += '\tif (length(final_velocity) > 0.001) {\n';
    code +=
      '\t\tfinal_velocity = normalize(final_velocity) * min(abs(length(final_velocity)), abs(texture(velocity_limit_curve, vec2(lifetime_percent)).r));\n';
    code += '\t}\n\n';
  }

  if (flags.disableZ) {
    code += '\tfinal_velocity.z = 0.0;\n\n';
  }

  code += '\tTRANSFORM[3].xyz += final_velocity * DELTA;\n\n';
  return code;
}

function angleAndColor(key: ParticleProcessKey): string {
  const { textures } = key;
  let code = '';
  code += '\tprocess_display_param(params, lifetime_percent);\n\n';

  code += '\tfloat base_angle = dynamic_params.angle;\n';
  if (textures.has('angle_curve')) {
    code += '\tbase_angle *= texture(angle_texture, vec2(lifetime_percent)).r;\n';
  }
  if (textures.has('angular_velocity_curve')) {
    code +=
      '\tbase_angle += CUSTOM.y * LIFETIME * dynamic_params.angular_velocity * texture(angular_velocity_texture, vec2(lifetime_percent)).r;\n';
  } else {
    code += '\tbase_angle += CUSTOM.y * LIFETIME * dynamic_params.angular_velocity;\n';
  }
  code += '\tCUSTOM.x = base_angle * degree_to_rad;\n';
  code += '\tCOLOR = params.color;\n\n';
  return code;
}

function orientation(key: ParticleProcessKey): string {
  const { flags } = key;
  let code = '';
  if (flags.disableZ) {
    if (flags.alignYToVelocity) {
      code += '\tif (length(final_velocity) > 0.0) {\n';
      code += '\t\tTRANSFORM[1].xyz = normalize(final_velocity);\n';
      code += '\t} else {\n';
      code += '\t\tTRANSFORM[1].xyz = normalize(TRANSFORM[1].xyz);\n';
      code += '\t}\n';
      code += '\tTRANSFORM[0].xyz = normalize(cross(TRANSFORM[1].xyz, TRANSFORM[2].xyz));\n';
      code += '\tTRANSFORM[2] = vec4(0.0, 0.0, 1.0, 0.0);\n';
    } else {
      code += '\tTRANSFORM[0] = vec4(cos(CUSTOM.x), -sin(CUSTOM.x), 0.0, 0.0);\n';
      code += '\tTRANSFORM[1] = vec4(sin(CUSTOM.x), cos(CUSTOM.x), 0.0, 0.0);\n';
      code += '\tTRANSFORM[2] = vec4(0.0, 0.0, 1.0, 0.0);\n';
    }
  } else {
    if (flags.alignYToVelocity) {
      code += '\tif (length(final_velocity) > 0.0) {\n';
      code += '\t\tTRANSFORM[1].xyz = normalize_or_else(final_velocity, vec3(0.0, 1.0, 0.0));\n';
      code += '\t} else {\n';
      code += '\t\tTRANSFORM[1].xyz = normalize_or_else(TRANSFORM[1].xyz, vec3(0.0, 1.0, 0.0));\n';
      code += '\t}\n';
      code += '\tif (TRANSFORM[1].xyz == normalize_or_else(TRANSFORM[0].xyz, vec3(1.0, 0.0, 0.0))) {\n';
      code +=
        '\t\tTRANSFORM[0].xyz = normalize_or_else(cross(TRANSFORM[1].xyz, TRANSFORM[2].xyz), vec3(1.0, 0.0, 0.0));\n';
      code +=
        '\t\tTRANSFORM[2].xyz = normalize_or_else(cross(TRANSFORM[0].xyz, TRANSFORM[1].xyz), vec3(0.0, 0.0, 1.0));\n';
      code += '\t} else {\n';
      code +=
        '\t\tTRANSFORM[2].xyz = normalize_or_else(cross(TRANSFORM[0].xyz, TRANSFORM[1].xyz), vec3(0.0, 0.0, 1.0));\n';
      code +=
        '\t\tTRANSFORM[0].xyz = normalize_or_else(cross(TRANSFORM[1].xyz, TRANSFORM[2].xyz), vec3(1.0, 0.0, 0.0));\n';
      code += '\t}\n';
    } else {
      code += '\tTRANSFORM[0].xyz = normalize_or_else(TRANSFORM[0].xyz, vec3(1.0, 0.0, 0.0));\n';
      code += '\tTRANSFORM[1].xyz = normalize_or_else(TRANSFORM[1].xyz, vec3(0.0, 1.0, 0.0));\n';
      code += '\tTRANSFORM[2].xyz = normalize_or_else(TRANSFORM[2].xyz, vec3(0.0, 0.0, 1.0));\n';
    }
    if (flags.rotateY) {
      code += '\tvec4 origin = TRANSFORM[3];\n';
      code +=
        '\tTRANSFORM = mat4(vec4(cos(CUSTOM.x), 0.0, -sin(CUSTOM.x), 0.0), vec4(0.0, 1.0, 0.0, 0.0), vec4(sin(CUSTOM.x), 0.0, cos(CUSTOM.x), 0.0), vec4(0.0, 0.0, 0.0, 1.0));\n';
      code += '\tTRANSFORM[3] = origin;\n';
    }
  }
  if (flags.disableZ) {
    code += '\tTRANSFORM[3].z = 0.0;\n\n';
  }
  return code;
}

function scale(key: ParticleProcessKey): string {
  const { textures } = key;
  let code = '';
  if (textures.has('scale_over_velocity_curve')) {
    code += '\tif (length(final_velocity) > 0.001) {\n';
    code +=
      '\t\tparams.scale *= texture(scale_over_velocity_curve, vec2(clamp(length(final_velocity) / (scale_over_velocity_max - scale_over_velocity_min), 0.0, 1.0), 0.0)).rgb;\n';
    code += '\t} else {\n';
    code += '\t\tparams.scale *= texture(scale_over_velocity_curve, vec2(0.0)).rgb;\n';
    code += '\t}\n';
  }
  code += '\tfloat scale_sign_x = params.scale.x < 0.0 ? -1.0 : 1.0;\n';
  code += '\tfloat scale_sign_y = params.scale.y < 0.0 ? -1.0 : 1.0;\n';
  code += '\tfloat scale_sign_z = params.scale.z < 0.0 ? -1.0 : 1.0;\n';
  code += '\tfloat scale_minimum = 0.001;\n';
  code += '\tTRANSFORM[0].xyz *= scale_sign_x * max(abs(params.scale.x), scale_minimum);\n';
  code += '\tTRANSFORM[1].xyz *= scale_sign_y * max(abs(params.scale.y), scale_minimum);\n';
  code += '\tTRANSFORM[2].xyz *= scale_sign_z * max(abs(params.scale.z), scale_minimum);\n';
  code += '\n';
  code += '\tCUSTOM.z = params.animation_offset + lifetime_percent * params.animation_speed;\n\n';
  return code;
}

function subEmitting(key: ParticleProcessKey): string {
  const { subEmitter } = key;
  let code = '';
  if (subEmitter !== 'DISABLED') {
    code += '\tint emit_count = 0;\n';
    switch (subEmitter) {
      case 'CONSTANT':
        code += '\tfloat interval_from = CUSTOM.y * LIFETIME - DELTA;\n';
        code += '\tfloat interval_rem = sub_emitter_frequency - mod(interval_from, sub_emitter_frequency);\n';
        code += '\tif (DELTA >= interval_rem) {\n';
        code += '\t\temit_count = 1;\n';
        code += '\t}\n';
        break;
      case 'AT_COLLISION':
        code += '\tif (COLLIDED) {\n';
        code += '\t\temit_count = sub_emitter_amount_at_collision;\n';
        code += '\t}\n';
        break;
      case 'AT_END':
        code += '\tif ((CUSTOM.y / CUSTOM.w * LIFETIME) > (LIFETIME - DELTA)) {\n';
        code += '\t\temit_count = sub_emitter_amount_at_end;\n';
        code += '\t}\n';
        break;
      case 'AT_START':
        code += '\tif (just_spawned) {\n';
        code += '\t\temit_count = sub_emitter_amount_at_start;\n';
        code += '\t}\n';
        break;
    }
    code += '\tfor (int i = 0; i < emit_count; i++) {\n';
    code += '\t\tuint flags = FLAG_EMIT_POSITION | FLAG_EMIT_ROT_SCALE;\n';
    code += '\t\tif (sub_emitter_keep_velocity) {\n';
    code += '\t\t\tflags |= FLAG_EMIT_VELOCITY;\n';
    code += '\t\t}\n';
    code += '\t\temit_subparticle(TRANSFORM, VELOCITY, vec4(0.0), vec4(0.0), flags);\n';
    code += '\t}\n\n';
  }
  return code;
}

function processTail(): string {
  let code = '';
  code += '\tif (CUSTOM.y > CUSTOM.w) {\n';
  code += '\t\tACTIVE = false;\n';
  code += '\t}\n';
  code += '}\n';
  return code;
}

export function processFunction(key: ParticleProcessKey): string {
  return [
    processHead,
    controlledDisplacement,
    forces,
    damping,
    collisionResponse,
    turbulence,
    velocityLimit,
    angleAndColor,
    orientation,
    scale,
    subEmitting,
    processTail,
  ]
    .map((part) => part(key))
    .join('');
}
