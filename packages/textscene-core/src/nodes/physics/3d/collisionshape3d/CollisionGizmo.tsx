import { perObject } from '@textscene/utils/perObject';
import type { Rgba } from '../../../../godot/math/math';
import type { Shape3DResource } from '../../../../resources/shapes/shape3d';
import { ConvexHullMesh } from '../../shared/ConvexHullMesh';
import { ShapeDebugMesh } from '../../shared/ShapeDebugMesh';
import { shapeDebugFaces } from '../../shared/shapeDebugFaces';
import { shapeDebugLines } from '../../shared/shapeDebugLines';
import { convexShapePoints } from '../../shared/useConvexDebugMesh';

interface CollisionGizmoProps {
  shape: Shape3DResource;
  /** The `debug_color` of the shape. */
  color: Rgba;
  /** The `debug_fill` of the shape. */
  isFilled: boolean;
}

// shape_3d.cpp:100-103
const linesOf = perObject(shapeDebugLines);
const facesOf = perObject(shapeDebugFaces);

export function CollisionGizmo({ shape, ...look }: CollisionGizmoProps) {
  if (shape.type === 'ConvexPolygonShape3D')
    return <ConvexHullMesh points={convexShapePoints(shape)} {...look} />;
  const lines = linesOf(shape);
  return (
    lines && <ShapeDebugMesh lines={lines} faces={look.isFilled ? facesOf(shape) : null} color={look.color} />
  );
}
