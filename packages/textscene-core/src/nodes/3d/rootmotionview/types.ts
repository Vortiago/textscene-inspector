import type { Rgba } from '../../../godot/math/math';
import type { VisualInstance3DProperties } from '../visualinstance3d/types';

/** The look of the grid at rest. */
export interface RootMotionLook {
  radius: number;
  cell_size: number;
  color: Rgba;
}

export interface RootMotionViewProperties extends VisualInstance3DProperties, RootMotionLook {}
