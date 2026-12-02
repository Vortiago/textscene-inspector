/** The steps of the first frame's settle (`particles_storage.cpp:1542-1563`). No THREE and no React. */

/** The longest settle the previewer runs: the top of the `lifetime` range (`gpu_particles_3d.cpp:825`). */
const MAX_SETTLE_SECONDS = 600;

/** `while (todo >= 0)` overshoots the last step, and `todo` is a double (`particles_storage.cpp:1559`). */
export function settleStepCount(seconds: number, frameTime: number): number {
  let steps = 0;
  for (let todo = Math.min(seconds, MAX_SETTLE_SECONDS); todo >= 0; todo -= frameTime) steps++;
  return steps;
}
