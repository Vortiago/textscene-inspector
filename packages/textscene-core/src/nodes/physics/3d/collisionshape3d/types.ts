import type { Node3DProperties } from '../../../base/node3d/types';
import type { OverridePhase } from '../../../../core/NodeRegistry';
import type { Rgba } from '../../../../godot/math/math';

/** The debug properties a shape holds, each left out where no node stores it. */
export interface DebugLook {
  color?: Rgba;
  isFilled?: boolean;
}

/** The debug properties one heading stores. */
export interface DebugLookWrite extends OverridePhase {
  look: DebugLook;
}

export interface CollisionShape3DProperties extends Node3DProperties {
  /** Reference to a collision-shape resource (BoxShape3D, ConvexPolygonShape3D, …). */
  shape?: string;
  /** When true the shape is inactive in physics; still drawn as a gizmo. */
  disabled?: boolean;
  /** What the node stores itself. A node on the same shape can store another look for both. */
  debugLook: DebugLook;
  /** One for each heading that stores a debug property, the scene of an instance before its outer scene. */
  debugLookWrites: readonly DebugLookWrite[];
}
