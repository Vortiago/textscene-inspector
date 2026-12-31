import type * as THREE from 'three';
import { debugModeForcesAlphaPass, drawnMaterialOf } from './debugSurfaces.js';
import type { PrepassDraw } from './depthPrepass.js';

/** Written only by `setNormalRoughnessDraw`. An entry goes with its material. */
// eslint-disable-next-line no-restricted-syntax -- `setNormalRoughnessDraw` writes it, so no read builds a value and perObject does not fit.
const normalRoughnessDraws = new WeakMap<THREE.Material, PrepassDraw>();

/** Sets how the normal-roughness prepass draws `material`'s surfaces: null keeps them out of it. */
export function setNormalRoughnessDraw(material: THREE.Material, draw: PrepassDraw | null): void {
  if (draw) normalRoughnessDraws.set(material, draw);
  else normalRoughnessDraws.delete(material);
}

/**
 * The draw its maker set, or its debug replacement's, null for a surface the prepass leaves out.
 * @perFrame
 */
export function normalRoughnessDrawOf(material: THREE.Material): PrepassDraw | null {
  if (debugModeForcesAlphaPass() || !normalRoughnessDraws.has(material)) return null;
  return normalRoughnessDraws.get(drawnMaterialOf(material)) ?? null;
}
