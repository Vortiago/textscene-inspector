import { perObject } from '@textscene/utils/perObject';
import type { Shape3DResource } from '../../../resources/shapes/shape3d';
import { decodeConvexPolygonShape3D } from '../../../resources/shapes/convexpolygonshape3d';
import { memoisedImport } from '../../../resources/memoisedImport';
import { useLazyModule } from '../../../resources/useLazyModule';
import { convexDebugMesh, type HullBuilder } from './convexDebugMesh';
import type { ConvexDebugMesh } from './flatHull';

// Lazy: the hull builder lives in three's examples bundle, off the static-paint closure until a gizmo shows.
const loadConvexGeometry = memoisedImport(() => import('three/addons/geometries/ConvexGeometry.js'));

const hullsBuiltBy = perObject((Builder: HullBuilder) =>
  perObject((points: Float32Array) => convexDebugMesh(points, Builder))
);

/** @canonical The points of a ConvexPolygonShape3D, one array for each shape */
export const convexShapePoints = perObject(
  (shape: Shape3DResource) => decodeConvexPolygonShape3D(shape.data).points
);

/**
 * `points` must hold its identity across renders: a new array rebuilds the hull.
 *
 * @canonical The debug lines and faces of a convex shape, loaded lazily
 */
export function useConvexDebugMesh(points: Float32Array): ConvexDebugMesh | null {
  const hullModule = useLazyModule(loadConvexGeometry);
  return hullModule && hullsBuiltBy(hullModule.ConvexGeometry)(points);
}
