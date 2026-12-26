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

type AtlasRead = 'unlit' | 'compare' | 'soft' | 'transmittance';

// eslint-disable-next-line no-restricted-syntax -- A declaration written by the shader, never built on a read.
const reads = new WeakMap<THREE.Material, AtlasRead>();

/** @canonical Declare how a material reads the shadow atlas before its first draw */
export function setAtlasRead(material: THREE.Material, read: AtlasRead): void {
  reads.set(material, read);
}

/**
 * @canonical Read the shadow atlas requirement of a material
 * @perFrame
 */
export function atlasRead(material: THREE.Material): AtlasRead {
  return UNLIT_TYPES.has(material.type) ? 'unlit' : (reads.get(material) ?? 'soft');
}

/**
 * True for a material this module does not know of: it may read a shadow map.
 * @perFrame
 */
export function readsLight(material: THREE.Material): boolean {
  return atlasRead(material) !== 'unlit';
}
