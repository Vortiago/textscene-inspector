import { storedReal as f } from '../../../godot/math/real.js';
import { fixedFrameSeconds, fixedSteps, type FrameSteps } from '../particleSteps/fixedSteps';
import { settleFrameTime, type SettledEmitter } from './process';

/**
 * The steps of one frame of `_update_internal` after the settle (`cpu_particles_3d.cpp:691-713`).
 *
 * @canonical the steps a CPU particle emitter runs in one frame
 */
export function frameSteps(emitter: SettledEmitter, remainder: number, delta: number): FrameSteps {
  const speedScale = f(emitter.speedScale);
  if (emitter.fixedFps <= 0) return { steps: [delta * speedScale], remainder };
  return fixedSteps(remainder + fixedFrameSeconds(delta), settleFrameTime(emitter), speedScale);
}
