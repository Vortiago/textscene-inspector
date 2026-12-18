import { vector3Length } from '../math/vector.js';

const f = Math.fround;

/** A viewport's `mesh_lod_threshold` in pixels when nothing sets it (viewport.h:316). */
export const DEFAULT_MESH_LOD_THRESHOLD = 1;

/**
 * 0 for the full surface, else one past the last LOD within the threshold (mesh_storage.h:479).
 * @perFrame
 */
export function surfaceLodIndex(
  lods: ArrayLike<{ readonly edgeLength: number }>,
  modelScale: number,
  distanceThreshold: number,
  meshLodThreshold: number
): number {
  let lod = 0;
  for (let i = 0; i < lods.length; i++) {
    const screenSize = f(f(lods[i]!.edgeLength * modelScale) / distanceThreshold);
    if (screenSize > meshLodThreshold) break;
    lod = i + 1;
  }
  return lod;
}

/**
 * 0 inside the box (render_forward_clustered.cpp:1073-1082).
 * @perFrame
 */
export function lodDistance(
  boxMin: ArrayLike<number>,
  boxMax: ArrayLike<number>,
  cameraPosition: ArrayLike<number>,
  isOrthogonal: boolean
): number {
  if (isOrthogonal) return 1;
  let squared = 0;
  for (let axis = 0; axis < 3; axis++) {
    const outside = Math.max(
      0,
      f(boxMin[axis]! - cameraPosition[axis]!),
      f(cameraPosition[axis]! - boxMax[axis]!)
    );
    squared = f(squared + f(outside * outside));
  }
  return f(Math.sqrt(squared));
}

/**
 * The largest axis scale of a column-major 4x4 matrix (renderer_geometry_instance.cpp:73-80, basis.cpp:287).
 * @perFrame
 */
export function lodModelScale(columnMajor: ArrayLike<number>): number {
  let largest = 0;
  for (let at = 0; at < 12; at += 4)
    largest = Math.max(largest, vector3Length(columnMajor[at]!, columnMajor[at + 1]!, columnMajor[at + 2]!));
  return largest;
}

/**
 * `Projection::get_lod_multiplier` (projection.cpp:897), from the projection's `columns[0][0]`.
 * @perFrame
 */
export function lodDistanceMultiplier(projectionXScale: number): number {
  return f(2 / projectionXScale);
}

/**
 * The viewport's `mesh_lod_threshold` in pixels over its width (renderer_viewport.cpp:317).
 * @perFrame
 */
export function screenMeshLodThreshold(meshLodThreshold: number, viewportWidth: number): number {
  return f(meshLodThreshold / viewportWidth);
}
