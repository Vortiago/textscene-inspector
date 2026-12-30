import { storedReal } from '../../../godot/math/real';
import { warnOnce } from '../../../utils/warnOnce';
import type { RootMotionLook } from './types';

/** About 67 MB of vertices, ten times the grid of radius 16 and cell 0.1, the inspector range. */
const MOST_REACH = 512;

// root_motion_view.cpp:132
/** The cells from the origin to each side, or null for a look that makes no cell or too many. */
export function cellReach({ radius, cell_size, color }: RootMotionLook): number | null {
  const cellsToRadius = storedReal(radius / cell_size);
  if (!(cellsToRadius > 0 && cellsToRadius < Infinity)) return null;
  const reach = Math.trunc(cellsToRadius + 1);
  if (reach <= MOST_REACH) return reach;
  warnOnce(
    color,
    'refused cells',
    `[RootMotionView] Drawing no grid: ${reach} cells to each side are too many`
  );
  return null;
}
