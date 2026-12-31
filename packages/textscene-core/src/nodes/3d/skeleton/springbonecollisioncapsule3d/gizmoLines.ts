import { vector3Add, vector3Scaled, type Vector3 } from '../../../../godot/math/vector.js';
import { vector3sFlat } from '../../../../resources/shapes/packedElements.js';
import {
  circleSegments,
  XY_CIRCLE_FROM_RIGHT,
  XZ_CIRCLE_FROM_FORWARD,
  YZ_CIRCLE_FROM_FORWARD,
} from '../springbonecollision3d/gizmoCircles.js';

const SIDES: readonly Vector3[] = [
  { x: 1, y: 0, z: 0 },
  { x: -1, y: 0, z: 0 },
  { x: 0, y: 0, z: -1 },
  { x: 0, y: 0, z: 1 },
];

/** `SpringBoneCollision3DGizmoPlugin::draw_capsule`, `spring_bone_3d_gizmo_plugin.cpp:352-397` */
export function capsuleGizmoLines(radius: number, height: number): Float32Array {
  const top: Vector3 = { x: 0, y: height * 0.5 - radius, z: 0 };
  const bottom = vector3Scaled(top, -1);
  return vector3sFlat([
    ...circleSegments(YZ_CIRCLE_FROM_FORWARD, radius, [top, bottom]),
    ...circleSegments(XY_CIRCLE_FROM_RIGHT, radius, [top, bottom]),
    ...circleSegments(XZ_CIRCLE_FROM_FORWARD, radius, [top, top]),
    ...circleSegments(XZ_CIRCLE_FROM_FORWARD, radius, [bottom, bottom]),
    ...SIDES.flatMap((side) => {
      const offset = vector3Scaled(side, radius);
      return [vector3Add(top, offset), vector3Add(bottom, offset)];
    }),
  ]);
}
