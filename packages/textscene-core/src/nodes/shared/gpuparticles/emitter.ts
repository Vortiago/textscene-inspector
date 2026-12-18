export interface GpuEmitter {
  emitting: boolean;
  amount: number;
  /** `amount_ratio`: the share of particles that live. */
  amountRatio: number;
  lifetime: number;
  oneShot: boolean;
  /** Seconds the first frame spends, in a double (`particles_storage.cpp:1542-1544`). */
  preprocess: number;
  explosiveness: number;
  randomness: number;
  fixedFps: number;
  /** `fract_delta`: a particle born mid-step gets only the rest of the step. */
  fractDelta: boolean;
  localCoords: boolean;
  useFixedSeed: boolean;
  seed: number;
  /** `interp_to_end`, which a shader reads as `INTERPOLATE_TO_END`. */
  interpToEnd: number;
  /** A double, which scales each frame's delta and not the settle (`particles_storage.cpp:1555-1565`). */
  speedScale: number;
  /** Whether a drawn particle moves on by the frame remainder of a `fixed_fps` emitter. */
  interpolate: boolean;
}
