/** Every sampler the uniform block declares with `repeat_disable`, in the order it emits them. */
export const CURVE_SAMPLERS = [
  { property: 'color_ramp', sampler: 'color_ramp' },
  { property: 'color_initial_ramp', sampler: 'color_initial_ramp' },
  { property: 'alpha_curve', sampler: 'alpha_curve' },
  { property: 'emission_curve', sampler: 'emission_curve' },
  { property: 'orbit_velocity_curve', sampler: 'orbit_velocity_curve' },
  { property: 'angular_velocity_curve', sampler: 'angular_velocity_texture' },
  { property: 'linear_accel_curve', sampler: 'linear_accel_texture' },
  { property: 'radial_accel_curve', sampler: 'radial_accel_texture' },
  { property: 'tangential_accel_curve', sampler: 'tangent_accel_texture' },
  { property: 'damping_curve', sampler: 'damping_texture' },
  { property: 'angle_curve', sampler: 'angle_texture' },
  { property: 'scale_curve', sampler: 'scale_curve' },
  { property: 'hue_variation_curve', sampler: 'hue_rot_curve' },
  { property: 'anim_speed_curve', sampler: 'animation_speed_curve' },
  { property: 'anim_offset_curve', sampler: 'animation_offset_curve' },
  { property: 'radial_velocity_curve', sampler: 'radial_velocity_curve' },
  { property: 'scale_over_velocity_curve', sampler: 'scale_over_velocity_curve' },
  { property: 'directional_velocity_curve', sampler: 'directional_velocity_curve' },
  { property: 'velocity_limit_curve', sampler: 'velocity_limit_curve' },
] as const;

/** The texture properties the key reads (`particle_process_material.cpp:2220-2304`). */
export const TEXTURE_PROPERTIES = [
  ...CURVE_SAMPLERS.map(({ property }) => property),
  'turbulence_influence_over_life',
  'emission_color_texture',
] as const;

export type TextureProperty = (typeof TEXTURE_PROPERTIES)[number];

/** `particle_process_material.cpp:1456-1672`. */
export const SAMPLER_OF_PROPERTY: Readonly<Record<string, string>> = {
  ...Object.fromEntries(CURVE_SAMPLERS.map(({ property, sampler }) => [property, sampler])),
  turbulence_influence_over_life: 'turbulence_influence_over_life',
  emission_point_texture: 'emission_texture_points',
  emission_normal_texture: 'emission_texture_normal',
  emission_color_texture: 'emission_texture_color',
};
