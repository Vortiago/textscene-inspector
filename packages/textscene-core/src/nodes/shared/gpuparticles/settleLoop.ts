/** The steps of the first frame's settle (`particles_storage.cpp:1542-1563`). No THREE and no React. */

import { GPU_PARTICLES_3D_LIFETIME_MAX } from '../../../godot/scene/gpuParticles.js';

/** `while (todo >= 0)` overshoots the last step, and `todo` is a double (`particles_storage.cpp:1559`). */
export function settleStepCount(seconds: number, frameTime: number): number {
  let steps = 0;
  // The previewer's own cap on a settle, not Godot's: the top of the `lifetime` range.
  for (let todo = Math.min(seconds, GPU_PARTICLES_3D_LIFETIME_MAX); todo >= 0; todo -= frameTime) steps++;
  return steps;
}
