/** The property stem and the uniform stem of each ranged parameter (`particle_process_material.h:49-68`). */
export const PARTICLE_PROCESS_MATERIAL_PARAMETER_STEMS = [
  ['initial_velocity', 'initial_linear_velocity'],
  ['angular_velocity', 'angular_velocity'],
  ['orbit_velocity', 'orbit_velocity'],
  ['linear_accel', 'linear_accel'],
  ['radial_accel', 'radial_accel'],
  ['tangential_accel', 'tangent_accel'],
  ['damping', 'damping'],
  ['angle', 'initial_angle'],
  ['scale', 'scale'],
  ['hue_variation', 'hue_variation'],
  ['anim_speed', 'anim_speed'],
  ['anim_offset', 'anim_offset'],
  ['turbulence_influence', 'turbulence_influence'],
  ['turbulence_initial_displacement', 'turbulence_initial_displacement'],
  ['radial_velocity', 'radial_velocity'],
  ['directional_velocity', 'directional_velocity'],
  ['scale_over_velocity', 'scale_over_velocity'],
] as const;

/** The constructor's value for the first twelve parameters (`particle_process_material.cpp:2379-2402`). */
export const PARTICLE_PROCESS_MATERIAL_CONSTRUCTED_PARAMETERS = [
  ['initial_linear_velocity', 0],
  ['angular_velocity', 0],
  ['orbit_velocity', 0],
  ['linear_accel', 0],
  ['radial_accel', 0],
  ['tangent_accel', 0],
  ['damping', 0],
  ['initial_angle', 0],
  ['scale', 1],
  ['hue_variation', 0],
  ['anim_speed', 0],
  ['anim_offset', 0],
] as const;

/** The upload for a zero gravity (`particle_process_material.cpp:1856`). */
export const PARTICLE_PROCESS_MATERIAL_ZERO_GRAVITY_UNIFORM: readonly [number, number, number] = [
  0, -0.000001, 0,
];
