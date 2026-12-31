import type { Rgba } from '../../../godot/math/math';
import { ShapeDebugMesh } from './ShapeDebugMesh';
import { useConvexDebugMesh } from './useConvexDebugMesh';

interface ConvexHullMeshProps {
  /** x, y, z for each point. A new array rebuilds the hull. */
  points: Float32Array;
  /** The `debug_color` of the shape. */
  color: Rgba;
  /** The `debug_fill` of the shape. */
  isFilled: boolean;
}

/** The debug mesh of one convex shape, which draws once the lazy hull builder loads. */
export function ConvexHullMesh({ points, color, isFilled }: ConvexHullMeshProps) {
  const hull = useConvexDebugMesh(points);
  return hull && <ShapeDebugMesh lines={hull.lines} faces={isFilled ? hull.faces : null} color={color} />;
}
