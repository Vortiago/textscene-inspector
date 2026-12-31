import { perObject } from '@textscene/utils/perObject';
import { decodeConvexPolygonShape3D } from '../../../resources/shapes/convexpolygonshape3d';
import type { Shape3DResource } from '../../../resources/shapes/shape3d';

/** @canonical The points of a ConvexPolygonShape3D, one array for each shape */
export const convexShapePoints = perObject(
  (shape: Shape3DResource) => decodeConvexPolygonShape3D(shape.data).points
);
