import * as THREE from 'three';
import { BEST_FIT_NORMALS_SIZE } from '../../godot/rendering/forwardClustered.js';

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

type TableFill = (renderer: THREE.WebGLRenderer, table: THREE.WebGLRenderTarget) => void;

/** Written once, by the module of the compute pass, which loads with the translator. */
let registeredFill: TableFill | null = null;

/** Sets the fill `fillBestFitNormalsTable` draws, so a caller fills the table without importing the pass. */
export function setBestFitNormalsFill(fill: TableFill): void {
  registeredFill = fill;
}

/**
 * Fills `renderer`'s table with the registered fill. Before the translator loads it fills nothing:
 * no surface reads the table then.
 * @perFrame
 */
export function fillBestFitNormalsTable(renderer: THREE.WebGLRenderer): void {
  if (!registeredFill || filledBy.has(renderer)) return;
  registeredFill(renderer, bestFitNormalsTable);
  filledBy.add(renderer);
}
