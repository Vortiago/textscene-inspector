import { storedReal } from '../../../godot/math/real';
import { FLOATS_PER_VERTEX, vector3Length } from '../../../godot/math/vector';
import { byteOf } from '../../../godot/project/image';
import { RGBA_BYTES } from '../../../resources/processing/mipChain';
import { cellReach } from './cellReach';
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

// root_motion_view.cpp:136-162
/** The grid before any root motion. */
export function rootMotionGrid(look: RootMotionLook): RootMotionGrid | null {
  const reach = cellReach(look);
  if (reach === null) return null;
  const { radius, cell_size, color } = look;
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
        const fade = Math.max(0, 1 - storedReal(vector3Length(x, 0, z) / radius));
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
