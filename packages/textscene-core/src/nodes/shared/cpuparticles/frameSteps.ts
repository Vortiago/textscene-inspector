import { storedReal as f } from '../../../godot/math/real.js';
import { fixedFrameSeconds, fixedSteps, oneStep, type FrameSteps } from '../particleSteps/fixedSteps';
import { settleFrameTime, type SettledEmitter } from './process';

/**
 * Writes the steps of one frame of `_update_internal` into `into` (cpu_particles_3d.cpp:691-713).
 *
 * @canonical the steps a CPU particle emitter runs in one frame
 * @perFrame
 */
export function frameSteps(
  emitter: SettledEmitter,
  remainder: number,
  delta: number,
  into: FrameSteps
): FrameSteps {
  const speedScale = f(emitter.speedScale);
  if (emitter.fixedFps <= 0) return oneStep(delta * speedScale, remainder, into);
  return fixedSteps(remainder + fixedFrameSeconds(delta), settleFrameTime(emitter), speedScale, into);
}
