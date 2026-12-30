import type { Node3DProperties } from '../../../base/node3d/types';
import type { Rgba } from '../../../../godot/math/math';

export interface CollisionShape3DProperties extends Node3DProperties {
  /** Reference to a collision-shape resource (BoxShape3D, ConvexPolygonShape3D, …). */
  shape?: string;
  /** When true the shape is inactive in physics; still drawn as a gizmo. */
  disabled?: boolean;
  /** Undefined where the node stores none, since a stored one also colours the shape's other nodes. */
  debugColor?: Rgba;
  /** Undefined where the node stores none, for the reason `debugColor` is. */
  debugFill?: boolean;
}
