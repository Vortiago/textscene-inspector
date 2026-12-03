import type { ParticleProcessKey } from './particleProcessMaterialKey.js';
import { EmissionShape } from '../../godot/scene/particles3d.js';

export function uniformBlock(key: ParticleProcessKey): string {
  const { textures, collision, emissionShape, hasEmissionColor, subEmitter, turbulenceEnabled } = key;
  let code = '';
  code += 'uniform vec3 direction;\n';
  code += 'uniform float spread;\n';
  code += 'uniform float flatness;\n';

  code += 'uniform float inherit_emitter_velocity_ratio = 0.0;\n';

  code += 'uniform float initial_linear_velocity_min;\n';
  code += 'uniform float initial_linear_velocity_max;\n';

  code += 'uniform float directional_velocity_min;\n';
  code += 'uniform float directional_velocity_max;\n';

  code += 'uniform float angular_velocity_min;\n';
  code += 'uniform float angular_velocity_max;\n';

  code += 'uniform float orbit_velocity_min;\n';
  code += 'uniform float orbit_velocity_max;\n';

  code += 'uniform float radial_velocity_min;\n';
  code += 'uniform float radial_velocity_max;\n';

  code += 'uniform float linear_accel_min;\n';
  code += 'uniform float linear_accel_max;\n';

  code += 'uniform float radial_accel_min;\n';
  code += 'uniform float radial_accel_max;\n';

  code += 'uniform float tangent_accel_min;\n';
  code += 'uniform float tangent_accel_max;\n';

  code += 'uniform float damping_min;\n';
  code += 'uniform float damping_max;\n';

  code += 'uniform float initial_angle_min;\n';
  code += 'uniform float initial_angle_max;\n';

  code += 'uniform float scale_min;\n';
  code += 'uniform float scale_max;\n';

  code += 'uniform float hue_variation_min;\n';
  code += 'uniform float hue_variation_max;\n';

  code += 'uniform float anim_speed_min;\n';
  code += 'uniform float anim_speed_max;\n';

  code += 'uniform float anim_offset_min;\n';
  code += 'uniform float anim_offset_max;\n';

  code += 'uniform float lifetime_randomness;\n';
  code += 'uniform vec3 emission_shape_offset = vec3(0.0);\n';
  code += 'uniform vec3 emission_shape_scale = vec3(1.0);\n';

  code += 'uniform vec3 velocity_pivot = vec3(0.0);\n';

  if (textures.has('scale_over_velocity_curve')) {
    code += 'uniform float scale_over_velocity_min = 0.0;\n';
    code += 'uniform float scale_over_velocity_max = 5.0;\n';
  }

  if (emissionShape === EmissionShape.SPHERE || emissionShape === EmissionShape.SPHERE_SURFACE) {
    code += 'uniform float emission_sphere_radius;\n';
  }
  if (emissionShape === EmissionShape.BOX) {
    code += 'uniform vec3 emission_box_extents;\n';
  }
  if (emissionShape === EmissionShape.DIRECTED_POINTS) {
    code += 'uniform sampler2D emission_texture_normal : hint_default_black;\n';
  }
  if (emissionShape === EmissionShape.POINTS || emissionShape === EmissionShape.DIRECTED_POINTS) {
    code += 'uniform sampler2D emission_texture_points : hint_default_black;\n';
    code += 'uniform int emission_texture_point_count;\n';
    if (hasEmissionColor) {
      code += 'uniform sampler2D emission_texture_color : hint_default_white;\n';
    }
  }
  if (emissionShape === EmissionShape.RING) {
    code += 'uniform vec3 emission_ring_axis;\n';
    code += 'uniform float emission_ring_height;\n';
    code += 'uniform float emission_ring_radius;\n';
    code += 'uniform float emission_ring_inner_radius;\n';
    code += 'uniform float emission_ring_cone_angle;\n';
  }

  if (subEmitter !== 'DISABLED') {
    if (subEmitter === 'CONSTANT') {
      code += 'uniform float sub_emitter_frequency;\n';
    }
    if (subEmitter === 'AT_END') {
      code += 'uniform int sub_emitter_amount_at_end;\n';
    }
    if (subEmitter === 'AT_COLLISION') {
      code += 'uniform int sub_emitter_amount_at_collision;\n';
    }
    if (subEmitter === 'AT_START') {
      code += 'uniform int sub_emitter_amount_at_start;\n';
    }
    code += 'uniform bool sub_emitter_keep_velocity;\n';
  }

  code += 'uniform vec4 color_value : source_color;\n';

  code += 'uniform vec3 gravity;\n';

  if (textures.has('color_ramp')) {
    code += 'uniform sampler2D color_ramp : repeat_disable;\n';
  }

  if (textures.has('color_initial_ramp')) {
    code += 'uniform sampler2D color_initial_ramp : repeat_disable;\n';
  }
  if (textures.has('alpha_curve')) {
    code += 'uniform sampler2D alpha_curve : repeat_disable;\n';
  }
  if (textures.has('emission_curve')) {
    code += 'uniform sampler2D emission_curve : repeat_disable;\n';
  }

  if (textures.has('orbit_velocity_curve')) {
    code += 'uniform sampler2D orbit_velocity_curve : repeat_disable;\n';
  }
  if (textures.has('angular_velocity_curve')) {
    code += 'uniform sampler2D angular_velocity_texture : repeat_disable;\n';
  }
  if (textures.has('linear_accel_curve')) {
    code += 'uniform sampler2D linear_accel_texture : repeat_disable;\n';
  }
  if (textures.has('radial_accel_curve')) {
    code += 'uniform sampler2D radial_accel_texture : repeat_disable;\n';
  }
  if (textures.has('tangential_accel_curve')) {
    code += 'uniform sampler2D tangent_accel_texture : repeat_disable;\n';
  }
  if (textures.has('damping_curve')) {
    code += 'uniform sampler2D damping_texture : repeat_disable;\n';
  }
  if (textures.has('angle_curve')) {
    code += 'uniform sampler2D angle_texture : repeat_disable;\n';
  }
  if (textures.has('scale_curve')) {
    code += 'uniform sampler2D scale_curve : repeat_disable;\n';
  }
  if (textures.has('hue_variation_curve')) {
    code += 'uniform sampler2D hue_rot_curve : repeat_disable;\n';
  }
  if (textures.has('anim_speed_curve')) {
    code += 'uniform sampler2D animation_speed_curve : repeat_disable;\n';
  }
  if (textures.has('anim_offset_curve')) {
    code += 'uniform sampler2D animation_offset_curve : repeat_disable;\n';
  }
  if (textures.has('radial_velocity_curve')) {
    code += 'uniform sampler2D radial_velocity_curve : repeat_disable;\n';
  }
  if (textures.has('scale_over_velocity_curve')) {
    code += 'uniform sampler2D scale_over_velocity_curve : repeat_disable;\n';
  }
  if (textures.has('directional_velocity_curve')) {
    code += 'uniform sampler2D directional_velocity_curve : repeat_disable;\n';
  }
  if (textures.has('velocity_limit_curve')) {
    code += 'uniform sampler2D velocity_limit_curve : repeat_disable;\n';
  }

  if (collision === 'RIGID') {
    code += 'uniform float collision_friction;\n';
    code += 'uniform float collision_bounce;\n';
  }

  if (turbulenceEnabled) {
    code += 'uniform float turbulence_noise_strength;\n';
    code += 'uniform float turbulence_noise_scale;\n';
    code += 'uniform float turbulence_influence_min;\n';
    code += 'uniform float turbulence_influence_max;\n';
    code += 'uniform float turbulence_initial_displacement_min;\n';
    code += 'uniform float turbulence_initial_displacement_max;\n';
    code += 'uniform float turbulence_noise_speed_random;\n';
    code += 'uniform vec3 turbulence_noise_speed = vec3(1.0, 1.0, 1.0);\n';
    if (textures.has('turbulence_influence_over_life')) {
      code += 'uniform sampler2D turbulence_influence_over_life;\n';
    }
  }

  code += '\n';
  return code;
}
