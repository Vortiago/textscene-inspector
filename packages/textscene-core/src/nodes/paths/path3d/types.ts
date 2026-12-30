import type { Rgba } from '../../../godot/math/math.js';
import type { Node3DProperties } from '../../base/node3d/types';

export interface Path3DProperties extends Node3DProperties {
  /** Raw `SubResource("…")` / `ExtResource("…")` reference to the Curve3D. */
  curve?: string;
  debug_custom_color?: Rgba;
}
