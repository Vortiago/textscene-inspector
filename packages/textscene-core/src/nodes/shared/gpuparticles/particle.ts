/** One GPU particle as `particles.glsl` holds it, and the frame of the emission transform it is born in. */

import type { Float3 } from './float3';

export interface GpuParticle {
  active: boolean;
  /** A trail section that waits for the frame its particle started in (`particles.glsl:293`). */
  isTrailed: boolean;
  /** `FRAME.cycle` at the restart, the `flags >> 16` that numbers the particle (`particles.glsl:445`). */
  cycle: number;
  /** `TRANSFORM[0..2]`, the columns of the basis. */
  columns: [Float3, Float3, Float3];
  /** `TRANSFORM[3].xyz`. */
  origin: Float3;
  velocity: Float3;
  /** `COLOR`, in linear light outside gl_compatibility and as authored in it. */
  color: [number, number, number, number];
  /** `CUSTOM`: the angle, the age, the animation frame and the share of the lifetime it lives. */
  custom: [number, number, number, number];
}

/** `EMISSION_TRANSFORM`: the columns of the basis and the origin. */
export interface EmissionFrame {
  columns: readonly [Float3, Float3, Float3];
  origin: Float3;
}
