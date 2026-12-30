import { storedReal } from '../../../godot/math/real';
import { ROOT_MOTION_VIEW_DEFAULTS } from '../../../godot/scene/rootMotionView';
import { warnOnce } from '../../../utils/warnOnce';
import type { RootMotionLook } from './types';

/** About 67 MB of vertices, ten times the grid of radius 16 and cell 0.1, the inspector range. */
const MOST_REACH = 512;

// root_motion_view.cpp:132
/** The cells from the origin to each side, or null for a look that shows no cell or has too many. */
export function cellReach({
  radius,
  cell_size,
}: Pick<RootMotionLook, 'radius' | 'cell_size'>): number | null {
  const cellsToRadius = storedReal(radius / cell_size);
  if (!(cellsToRadius > 0 && cellsToRadius < Infinity)) return null;
  const reach = Math.trunc(cellsToRadius + 1);
  if (reach <= MOST_REACH) return reach;
  warnOnce(
    ROOT_MOTION_VIEW_DEFAULTS,
    `refused reach ${reach}`,
    `[RootMotionView] Drawing no grid: this radius and cell_size need ${reach} cells to each side, expected at most ${MOST_REACH}`
  );
  return null;
}
