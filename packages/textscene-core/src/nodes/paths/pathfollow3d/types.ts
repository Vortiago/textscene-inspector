/** PathFollow3D: positions its children along the parent Path3D's curve. */

import type { Node3DProperties } from '../../base/node3d/types';

import type { Transform3D } from '../../../godot/math/transform3d';

export interface FollowPose {
  transform: Transform3D;
  position: readonly [number, number, number];
  quaternion: readonly [number, number, number, number];
  scale: readonly [number, number, number];
}

export interface PathFollow3DProperties extends Node3DProperties {
  /** Present after live placement. A later explicit transform supersedes the sampled channels. */
  curvePose?: FollowPose | null;
  /** Absolute distance along the curve, world units. Undefined when unset. */
  progress?: number;
  /** Fraction along the curve, 0..1. Godot drops it at load, so nothing positions from it. Undefined when unset. */
  progress_ratio?: number;
  /** Offset perpendicular to the curve along the oriented right axis (Godot default 0). */
  h_offset: number;
  /** Offset perpendicular to the curve along the oriented up axis (Godot default 0). */
  v_offset: number;
  /** How children are rotated to the curve (Godot default XYZ). */
  rotation_mode: number;
  /** Cubic (true) or linear interpolation between baked points (Godot default true). */
  cubic_interp: boolean;
  /** Wrap progress past the curve ends (Godot default true). */
  loop: boolean;
  /** Apply the curve's tilt (roll) after posture correction in rotating modes (Godot default true). */
  tilt_enabled: boolean;
  /** Treat the model's front as +Z instead of -Z (Godot default false). */
  use_model_front: boolean;
}
