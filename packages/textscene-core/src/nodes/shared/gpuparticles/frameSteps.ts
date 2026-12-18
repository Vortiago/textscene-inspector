import { fixedFrameSeconds, fixedSteps, oneStep, type FrameSteps } from '../particleSteps/fixedSteps';
import type { GpuEmitter } from './emitter';
import { gpuFrameTime } from './settle';

/** Writes the steps of one frame of `update_particles` into `into` (particles_storage.cpp:1565-1584). */
export function gpuFrameSteps(
  emitter: GpuEmitter,
  isTrailed: boolean,
  remainder: number,
  delta: number,
  into: FrameSteps
): FrameSteps {
  const timeScale = Math.max(emitter.speedScale, 0);
  if (emitter.fixedFps <= 0 && !isTrailed) return oneStep(delta * timeScale, remainder, into);
  return fixedSteps(
    remainder + fixedFrameSeconds(delta) * timeScale,
    gpuFrameTime(emitter, isTrailed),
    1,
    into
  );
}
