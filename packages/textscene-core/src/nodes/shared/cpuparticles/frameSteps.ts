import { storedReal as f } from '../../../godot/math/real.js';
import { settleFrameTime, type SettledEmitter } from './process';

/** The steps of one frame, each at `speed_scale`, and the remainder kept for the next. */
export interface FrameSteps {
  steps: number[];
  remainder: number;
}

/** A longer frame steps no more, so a stall cannot snowball (`cpu_particles_3d.cpp:695`). */
const MAX_FIXED_FRAME_SECONDS = 0.1;
/** A frame of no time still steps a fixed emitter a little (`cpu_particles_3d.cpp:697`). */
const MIN_FIXED_FRAME_SECONDS = 0.001;

/**
 * The steps of one frame of `_update_internal` after the settle (`cpu_particles_3d.cpp:691-713`).
 *
 * @canonical the steps a CPU particle emitter runs in one frame
 */
export function frameSteps(emitter: SettledEmitter, remainder: number, delta: number): FrameSteps {
  const speedScale = f(emitter.speedScale);
  if (emitter.fixedFps <= 0) return { steps: [delta * speedScale], remainder };
  const frameTime = settleFrameTime(emitter);
  const steps: number[] = [];
  let todo = remainder + fixedFrameSeconds(delta);
  for (; todo >= frameTime; todo -= frameTime) steps.push(frameTime * speedScale);
  return { steps, remainder: todo };
}

/** The frame delta a `fixed_fps` emitter fills its steps from, for CPU and GPU emitters alike. */
export function fixedFrameSeconds(delta: number): number {
  if (delta > MAX_FIXED_FRAME_SECONDS) return MAX_FIXED_FRAME_SECONDS;
  return delta <= 0 ? MIN_FIXED_FRAME_SECONDS : delta;
}
