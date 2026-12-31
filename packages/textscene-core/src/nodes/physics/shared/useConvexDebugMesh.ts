import { perObject } from '@textscene/utils/perObject';
import { memoisedImport } from '../../../resources/memoisedImport';
import { useLazyModule } from '../../../resources/useLazyModule';
import { convexDebugMesh, type HullBuilder } from './convexDebugMesh';
import type { ConvexDebugMesh } from './flatHull';

// Lazy: the hull builder lives in three's examples bundle, off the static-paint closure until a gizmo shows.
const loadConvexGeometry = memoisedImport(() => import('three/addons/geometries/ConvexGeometry.js'));

const hullsBuiltBy = perObject((Builder: HullBuilder) =>
  perObject((points: Float32Array) => convexDebugMesh(points, Builder))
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
