/**
 * The materials whose programs read no light, so a render that draws only them reads no shadow map.
 * Any other material may read one: a material this module does not know of counts as a reader.
 */

import type * as THREE from 'three';

/** three's materials whose programs take no light (r187 `WebGLRenderer.js` `materialNeedsLights`). */
const UNLIT_TYPES: ReadonlySet<string> = new Set([
  'MeshBasicMaterial',
  'LineBasicMaterial',
  'LineDashedMaterial',
  'PointsMaterial',
  'SpriteMaterial',
]);

/** Written only by `setUnlit`. An entry goes with its material. */
const unlit = new WeakSet<THREE.Material>();

/** Records that `material`'s program reads no light: Godot's `render_mode unshaded`. */
export function setUnlit(material: THREE.Material): void {
  unlit.add(material);
}

/** @perFrame */
export function readsLight(material: THREE.Material): boolean {
  return !UNLIT_TYPES.has(material.type) && !unlit.has(material);
}
