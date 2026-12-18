const f = Math.fround;

/** A viewport's `mesh_lod_threshold` in pixels when nothing sets it (viewport.h:316). */
export const DEFAULT_MESH_LOD_THRESHOLD = 1;

/** 0 for the full surface, else one past the last LOD within the threshold (mesh_storage.h:479). */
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

/** 0 inside the box (render_forward_clustered.cpp:1073-1082). */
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

/** The largest axis scale of a row-major 3x3 basis (renderer_geometry_instance.cpp:73-80, basis.cpp:287). */
export function lodModelScale(basis: ArrayLike<number>): number {
  let largest = 0;
  for (let column = 0; column < 3; column++) {
    const x = basis[column]!;
    const y = basis[3 + column]!;
    const z = basis[6 + column]!;
    largest = Math.max(largest, f(Math.sqrt(f(f(f(x * x) + f(y * y)) + f(z * z)))));
  }
  return largest;
}

/** `Projection::get_lod_multiplier` (projection.cpp:897), from the projection's `columns[0][0]`. */
export function lodDistanceMultiplier(projectionXScale: number): number {
  return f(2 / projectionXScale);
}

/** The viewport's `mesh_lod_threshold` in pixels over its width (renderer_viewport.cpp:317). */
export function screenMeshLodThreshold(meshLodThreshold: number, viewportWidth: number): number {
  return f(meshLodThreshold / viewportWidth);
}
