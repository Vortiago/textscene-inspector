import { basisColumn, IDENTITY_BASIS, type BasisComponents } from '../../../../godot/math/basis.js';
import {
  normalizedVector2,
  VECTOR2_ZERO,
  vector2AngleTo,
  vector3Dot,
  vector3Unit,
  vector3Add,
  vector3Scaled,
  type Vector2,
  type Vector3,
} from '../../../../godot/math/vector.js';
import { Vector3Axis } from '../../../../godot/math/vector3Axis.js';
import { axisFromBoneAxis, BoneAxis } from '../../../../godot/scene/skeletonModifier.js';

// skeleton_modifier_3d.cpp:228-242
/** @canonical The direction of a Vector3 axis in a basis */
export function axisVector(axis: number, basis: BasisComponents = IDENTITY_BASIS): Vector3 {
  if (axis < Vector3Axis.X || axis > Vector3Axis.Z) return { x: 0, y: 0, z: 0 };
  const [x, y, z] = basisColumn(basis, axis);
  return { x, y, z };
}

// look_at_modifier_3d.cpp:624-647
/** @canonical The signed basis column for a bone axis */
export function basisVectorFromBoneAxis(basis: BasisComponents, forward: number): Vector3 {
  if (forward < BoneAxis.PLUS_X || forward > BoneAxis.MINUS_Z) return { x: 0, y: 0, z: 0 };
  const column = axisVector(axisFromBoneAxis(forward), basis);
  return forward % 2 === 0 ? column : vector3Scaled(column, -1);
}

// look_at_modifier_3d.cpp:649-652
/** @canonical The secondary rotation axis for a forward and primary axis */
export function secondaryRotationAxis(forward: number, primary: number): number {
  const plane = vector3Add(basisVectorFromBoneAxis(IDENTITY_BASIS, forward), axisVector(primary));
  return plane.x === 0 ? Vector3Axis.X : plane.y === 0 ? Vector3Axis.Y : Vector3Axis.Z;
}

// look_at_modifier_3d.cpp:654-669
/** @canonical Project a 3D direction onto the look-at rotation plane */
export function projectionVector({ x, y, z }: Vector3, axis: number): Vector2 {
  switch (axis) {
    case Vector3Axis.X:
      return { x: z, y };
    case Vector3Axis.Y:
      return { x, y: z };
    case Vector3Axis.Z:
      return { x: y, y: x };
    default:
      return VECTOR2_ZERO;
  }
}

// basis.h:343-348
/** @canonical Transform a direction by the transpose of a Basis */
export function basisXformInverse(basis: BasisComponents, { x, y, z }: Vector3): Vector3 {
  const dot = (column: number) => vector3Dot(basisColumn(basis, column), [x, y, z]);
  return { x: dot(0), y: dot(1), z: dot(2) };
}

// aim_modifier_3d.cpp:233-248, look_at_modifier_3d.cpp:716-778
/** @canonical The local rotation toward a target projected onto one bone axis plane */
export function projectedAngle(
  basis: BasisComponents,
  forward: number,
  target: Vector3,
  axis: number
): number {
  const projected = (vector: Vector3) =>
    normalizedVector2(projectionVector(basisXformInverse(basis, vector), axis));
  const current = vector3Unit(basisVectorFromBoneAxis(basis, forward));
  return vector2AngleTo(projected(target), projected(current));
}
