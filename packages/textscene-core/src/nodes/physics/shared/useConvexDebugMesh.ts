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
  perObject((shape: Shape3DResource) =>
    convexDebugMesh(decodeConvexPolygonShape3D(shape.data).points, Builder)
  )
);

/**
 * `shape` must hold its identity across renders: a new one rebuilds the hull.
 *
 * @canonical A ConvexPolygonShape3D's debug lines and faces, loaded lazily
 */
export function useConvexDebugMesh(shape: Shape3DResource): ConvexDebugMesh | null {
  const hullModule = useLazyModule(loadConvexGeometry);
  return hullModule && hullsBuiltBy(hullModule.ConvexGeometry)(shape);
}
