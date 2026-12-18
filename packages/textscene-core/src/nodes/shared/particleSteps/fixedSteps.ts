/** The steps of one frame and the remainder a fixed-rate emitter keeps for the next. */
export interface FrameSteps {
  steps: number[];
  remainder: number;
}

/** A longer frame steps no more, so a stall cannot snowball (`cpu_particles_3d.cpp:695`). */
const MAX_FIXED_FRAME_SECONDS = 0.1;
/** A frame of no time still steps a fixed emitter a little (`cpu_particles_3d.cpp:697`). */
const MIN_FIXED_FRAME_SECONDS = 0.001;

/**
 * The frame delta a `fixed_fps` emitter fills its steps from, for CPU and GPU emitters alike.
 *
 * @canonical the clamped frame delta of a fixed-rate particle emitter
 */
export function fixedFrameSeconds(delta: number): number {
  if (delta > MAX_FIXED_FRAME_SECONDS) return MAX_FIXED_FRAME_SECONDS;
  return delta <= 0 ? MIN_FIXED_FRAME_SECONDS : delta;
}

/**
 * The `frameTime` steps that `todo` seconds hold, each scaled by `stepScale`, and the seconds left.
 *
 * @canonical the fixed-rate steps of one particle frame
 */
export function fixedSteps(todo: number, frameTime: number, stepScale: number): FrameSteps {
  const steps: number[] = [];
  let left = todo;
  for (; left >= frameTime; left -= frameTime) steps.push(frameTime * stepScale);
  return { steps, remainder: left };
}
