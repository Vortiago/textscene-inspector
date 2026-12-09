import type * as THREE from 'three';

/** Built-in materials outside r187 `WebGLRenderer.js` `materialNeedsLights`: their programs take no light. */
const UNLIT_TYPES: ReadonlySet<string> = new Set([
  'MeshBasicMaterial',
  'MeshDepthMaterial',
  'MeshDistanceMaterial',
  'MeshNormalMaterial',
  'MeshMatcapMaterial',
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

/**
 * True for a material this module does not know of: it may read a shadow map.
 * @perFrame
 */
export function readsLight(material: THREE.Material): boolean {
  return !UNLIT_TYPES.has(material.type) && !unlit.has(material);
}
