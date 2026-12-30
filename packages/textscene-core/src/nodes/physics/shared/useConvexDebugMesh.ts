import { useMemo } from 'react';
import type { Shape3DResource } from '../../../resources/shapes/shape3d';
import { decodeConvexPolygonShape3D } from '../../../resources/shapes/convexpolygonshape3d';
import { memoisedImport } from '../../../resources/memoisedImport';
import { useLazyModule } from '../../../resources/useLazyModule';
import { convexDebugMesh, type ConvexDebugMesh } from './convexDebugMesh';

// Lazy: the hull builder lives in three's examples bundle, off the static-paint closure until a gizmo shows.
const loadConvexGeometry = memoisedImport(() => import('three/addons/geometries/ConvexGeometry.js'));

/**
 * `shape` must hold its identity across renders: a new one rebuilds the hull.
 *
 * @canonical A ConvexPolygonShape3D's debug lines and faces, loaded lazily
 */
export function useConvexDebugMesh(shape: Shape3DResource): ConvexDebugMesh | null {
  const hullModule = useLazyModule(loadConvexGeometry);
  return useMemo(() => {
    if (!hullModule) return null;
    return convexDebugMesh(decodeConvexPolygonShape3D(shape.data).points, hullModule.ConvexGeometry);
  }, [hullModule, shape]);
}
