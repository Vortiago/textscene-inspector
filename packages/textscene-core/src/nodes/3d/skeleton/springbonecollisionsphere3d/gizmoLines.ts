import { vector3sFlat } from '../../../../resources/shapes/packedElements.js';
import {
  circleSegments,
  XY_CIRCLE_FROM_RIGHT,
  XZ_CIRCLE_FROM_FORWARD,
  YZ_CIRCLE_FROM_UP,
} from '../springbonecollision3d/gizmoCircles.js';

/** `SpringBoneCollision3DGizmoPlugin::draw_sphere`, `spring_bone_3d_gizmo_plugin.cpp:328-350` */
export function sphereGizmoLines(radius: number): Float32Array {
  return vector3sFlat(
    [YZ_CIRCLE_FROM_UP, XY_CIRCLE_FROM_RIGHT, XZ_CIRCLE_FROM_FORWARD].flatMap((circle) =>
      circleSegments(circle, radius)
    )
  );
}
