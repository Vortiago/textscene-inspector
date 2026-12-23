/** The cube draws about 6,000 pixels In-game. A blank canvas scores 0. */
export const CUBE_INK_FLOOR = 2000;
/** The bar draws about 10,700 pixels at the stage's fit zoom, and the stage with no content about 1,000. */
export const BAR_INK_FLOOR = 5000;

/** One line for a view that drew under `inkFloor` pixels by the end of its wait, or none. */
export function inkFailures(view, ink, inkFloor) {
  if (ink >= inkFloor) return [];
  return [`${view}: expected at least ${inkFloor} drawn pixels, got ${ink}`];
}
