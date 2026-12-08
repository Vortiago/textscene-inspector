import * as THREE from 'three';

/** Godot's table is 1024 texels square (`render_forward_clustered.cpp:5058-5064`). */
export const BEST_FIT_NORMALS_SIZE = 1024;

/** Every encoder reads this one R8 table by its nearest texel, as Godot binds one. */
export const bestFitNormalsTable = new THREE.WebGLRenderTarget(BEST_FIT_NORMALS_SIZE, BEST_FIT_NORMALS_SIZE, {
  depthBuffer: false,
  generateMipmaps: false,
  type: THREE.UnsignedByteType,
  format: THREE.RedFormat,
  minFilter: THREE.NearestFilter,
  magFilter: THREE.NearestFilter,
});
bestFitNormalsTable.texture.name = 'BestFitNormals';

/** Written only by `filledBestFitNormalsTable`: the renderers whose copy of the table holds its values. */
const filledBy = new WeakSet<THREE.WebGLRenderer>();

/**
 * The table, which `fill` draws for `renderer` on its first call, by whichever path draws first.
 *
 * @canonical Godot's best-fit normal table
 * @perFrame
 */
export function filledBestFitNormalsTable(
  renderer: THREE.WebGLRenderer,
  fill: (table: THREE.WebGLRenderTarget) => void
): THREE.Texture {
  if (!filledBy.has(renderer)) {
    fill(bestFitNormalsTable);
    filledBy.add(renderer);
  }
  return bestFitNormalsTable.texture;
}
