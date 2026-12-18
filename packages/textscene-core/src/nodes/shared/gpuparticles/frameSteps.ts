import { fixedFrameSeconds, type FrameSteps } from '../cpuparticles/frameSteps';
import type { GpuEmitter } from './emitter';
import { gpuFrameTime } from './settle';

/** The steps of one frame of `update_particles` after the settle (`particles_storage.cpp:1565-1584`). */
export function gpuFrameSteps(
  emitter: GpuEmitter,
  isTrailed: boolean,
  remainder: number,
  delta: number
): FrameSteps {
  const timeScale = Math.max(emitter.speedScale, 0);
  if (emitter.fixedFps <= 0 && !isTrailed) return { steps: [delta * timeScale], remainder };
  const frameTime = gpuFrameTime(emitter, isTrailed);
  const steps: number[] = [];
  let todo = remainder + fixedFrameSeconds(delta) * timeScale;
  for (; todo >= frameTime; todo -= frameTime) steps.push(frameTime);
  return { steps, remainder: todo };
}
