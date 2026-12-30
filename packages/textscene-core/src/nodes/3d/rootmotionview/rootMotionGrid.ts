import { storedReal } from '../../../godot/math/real';
import { FLOATS_PER_VERTEX } from '../../../godot/math/vector';
import { byteOf } from '../../../godot/project/image';
import { RGBA_BYTES } from '../../../resources/processing/mipChain';
import { warnOnce } from '../../../utils/warnOnce';
import type { RootMotionLook } from './types';

export interface RootMotionGrid {
  /** `xyz` for each end of each segment. */
  positions: Float32Array;
  /** The stored RGBA8 bytes for each end. */
  colors: Uint8Array;
}

/** The corners each cell draws, as steps along x and z: its x side, then its z side. */
const CELL_ENDS = [
  [0, 0],
  [1, 0],
  [0, 0],
  [0, 1],
] as const;

/** About 67 MB of vertices, ten times the grid of radius 16 and cell 0.1, the inspector range. */
const MOST_REACH = 512;

// root_motion_view.cpp:132-164
/** The grid before any root motion, or null for a look that makes no cell or too many. */
export function rootMotionGrid({ radius, cell_size, color }: RootMotionLook): RootMotionGrid | null {
  const reach = Math.trunc(storedReal(radius / cell_size) + 1);
  // The cast of infinity to `int` is negative on x86, so Godot draws no cell.
  if (!(reach > 0) || reach === Infinity) return null;
  if (reach > MOST_REACH) {
    warnOnce(
      color,
      'refused cells',
      `[RootMotionView] Drawing no grid: ${reach} cells to each side are too many`
    );
    return null;
  }
  const endCount = (2 * reach) ** 2 * CELL_ENDS.length;
  const positions = new Float32Array(endCount * FLOATS_PER_VERTEX);
  const colors = new Uint8Array(endCount * RGBA_BYTES);
  const [red, green, blue] = [byteOf(color.r), byteOf(color.g), byteOf(color.b)];

  let position = 0;
  let channel = 0;
  for (let i = -reach; i < reach; i++) {
    for (let j = -reach; j < reach; j++) {
      for (const [stepX, stepZ] of CELL_ENDS) {
        const x = storedReal((i + stepX) * cell_size);
        const z = storedReal((j + stepZ) * cell_size);
        const fade = Math.max(0, 1 - storedReal(storedReal(Math.hypot(x, z)) / radius));
        positions[position] = x;
        positions[position + 2] = z;
        position += FLOATS_PER_VERTEX;
        colors[channel++] = red;
        colors[channel++] = green;
        colors[channel++] = blue;
        colors[channel++] = byteOf(storedReal(color.a * fade));
      }
    }
  }
  return { positions, colors };
}
