import type { Rgba } from '../../../../godot/math/math';
import type { Node3DProperties } from '../../../base/node3d/types';

export interface CollisionPolygon3DProperties extends Node3DProperties {
  /** x, y for each point. */
  polygon: Float32Array;
  depth: number;
  disabled: boolean;
  debugColor: Rgba;
  /** The stored `debug_fill`. */
  isFilled: boolean;
}
