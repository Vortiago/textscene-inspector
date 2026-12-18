import type { Transform3D } from '../math/transform3d.js';

/** `particles_copy.glsl:213`: no scale, at minus infinity, so that even a billboard draws nothing. */
export const HIDDEN_PARTICLE_TRANSFORM: Transform3D = Object.freeze({
  basis_x: Object.freeze({ x: 0, y: 0, z: 0 }),
  basis_y: Object.freeze({ x: 0, y: 0, z: 0 }),
  basis_z: Object.freeze({ x: 0, y: 0, z: 0 }),
  origin: Object.freeze({ x: -Infinity, y: -Infinity, z: -Infinity }),
});
