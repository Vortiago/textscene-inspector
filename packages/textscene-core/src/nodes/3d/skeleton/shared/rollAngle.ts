/** The roll of a rotation about an axis, which the SkeletonModifier3D family masks and copies by. */

import { normalizedVector3, vector3DotComponents, vector3Scaled } from '../../../../godot/math/vector.js';
import { storedReal as f } from '../../../../godot/math/real.js';
import {
  normalizedQuaternion,
  quaternionLength,
  type Quaternion,
} from '../../../../godot/math/quaternion.js';
import type { Vector3 } from '../../../../godot/math/vector.js';
import { acosClamped, CMP_EPSILON, fposmodp, TAU } from '../../../../godot/math/math.js';

/** `SkeletonModifier3D::symmetrize_angle` (`skeleton_modifier_3d.cpp:341-344`): `angle` in (-pi, pi]. */
function symmetrizedAngle(angle: number): number {
  const wrapped = fposmodp(angle, TAU);
  return wrapped > Math.PI ? wrapped - TAU : wrapped;
}

/**
 * `SkeletonModifier3D::get_roll_angle` (`skeleton_modifier_3d.cpp:346-378`): the angle of the part of
 * `rotation` that turns about `axis`, signed by which way it turns. Zero where nothing turns there.
 *
 * @canonical The roll angle of a rotation about an axis
 */
export function rollAngle(rotation: Quaternion, axis: Vector3): number {
  const [ax, ay, az] = normalizedVector3(axis.x, axis.y, axis.z);
  const project = ({ x, y, z }: Vector3) => vector3DotComponents(x, y, z, ax, ay, az);
  const roll = { ...vector3Scaled({ x: ax, y: ay, z: az }, project(rotation)), w: f(rotation.w) };
  const length = quaternionLength(roll);
  if (!(length > CMP_EPSILON)) return 0;
  const normalized = normalizedQuaternion(roll, length);
  const angle = 2 * acosClamped(normalized.w);
  const direction = project(normalized) > 0 ? 1 : -1;
  return symmetrizedAngle(angle * direction);
}
