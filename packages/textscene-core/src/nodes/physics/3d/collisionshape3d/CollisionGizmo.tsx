import { useMemo } from 'react';
import type { Rgba } from '../../../../godot/math/math';
import type { Shape3DResource } from '../../../../resources/shapes/shape3d';
import { ShapeDebugMesh } from '../../shared/ShapeDebugMesh';
import { shapeDebugFaces } from '../../shared/shapeDebugFaces';
import { shapeDebugLines } from '../../shared/shapeDebugLines';
import { useConvexDebugMesh } from '../../shared/useConvexDebugMesh';

interface CollisionGizmoProps {
  shape: Shape3DResource;
  /** The `debug_color` of the shape. */
  color: Rgba;
  /** The `debug_fill` of the shape. */
  isFilled: boolean;
}

export function CollisionGizmo(props: CollisionGizmoProps) {
  return props.shape.type === 'ConvexPolygonShape3D' ? <HullMesh {...props} /> : <ShapeMesh {...props} />;
}

function ShapeMesh({ shape, color, isFilled }: CollisionGizmoProps) {
  const lines = useMemo(() => shapeDebugLines(shape), [shape]);
  const faces = useMemo(() => (isFilled ? shapeDebugFaces(shape) : null), [shape, isFilled]);
  return lines && <ShapeDebugMesh lines={lines} faces={faces} color={color} />;
}

/** The mesh of a convex shape, which draws once the lazy hull builder loads. */
function HullMesh({ shape, color, isFilled }: CollisionGizmoProps) {
  const hull = useConvexDebugMesh(shape);
  return hull && <ShapeDebugMesh lines={hull.lines} faces={isFilled ? hull.faces : null} color={color} />;
}
