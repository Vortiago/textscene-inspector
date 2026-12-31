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

/** The table is filled once per state. Three replaces that state on a context restore. */
const filledBy = new WeakSet<THREE.WebGLState>();

type TableFill = (renderer: THREE.WebGLRenderer, table: THREE.WebGLRenderTarget) => void;

/** Written once, by the module of the compute pass, which loads with the translator. */
let registeredFill: TableFill | null = null;

/** Sets the fill `fillBestFitNormalsTable` draws, so a caller fills the table without importing the pass. */
export function setBestFitNormalsFill(fill: TableFill): void {
  registeredFill = fill;
}

/**
 * render_forward_clustered.cpp:5050-5085
 *
 * @canonical Godot's best-fit normal table
 * @perFrame
 */
export function fillBestFitNormalsTable(renderer: THREE.WebGLRenderer): void {
  if (!registeredFill || filledBy.has(renderer.state)) return;
  registeredFill(renderer, bestFitNormalsTable);
  filledBy.add(renderer.state);
}
