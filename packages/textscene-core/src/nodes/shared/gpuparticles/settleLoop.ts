/** The steps of the first frame's settle (`particles_storage.cpp:1542-1563`). No THREE and no React. */

/** The top of the range hint of `preprocess` (`gpu_particles_3d.cpp`), where a settle stops. */
const MAX_SETTLE_SECONDS = 600;

/**
 * How many steps of `frameTime` the first frame runs: `while (todo >= 0)` overshoots the last step
 * (`:1559-1563`). The `todo` it subtracts is a double.
 */
export function settleStepCount(seconds: number, frameTime: number): number {
  let steps = 0;
  for (let todo = Math.min(seconds, MAX_SETTLE_SECONDS); todo >= 0; todo -= frameTime) steps++;
  return steps;
}
