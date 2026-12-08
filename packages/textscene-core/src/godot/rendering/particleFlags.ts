/** `particles.glsl:92`. */
export const PARTICLE_FLAG_ACTIVE = 1;
/** `particles.glsl:94`. */
export const PARTICLE_FLAG_TRAILED = 4;
/** `particles.glsl:96`: the cycle a particle restarted in sits above it. */
export const PARTICLE_FRAME_SHIFT = 16;

/** The words of each member of `ParticleEmission` (`particles.glsl:135`). */
export const PARTICLE_EMISSION_MEMBERS = [
  ['xform', 16],
  ['velocity', 3],
  ['flags', 1],
  ['color', 4],
  ['custom', 4],
] as const;
