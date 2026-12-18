import type * as THREE from 'three';
import { rowTextureHolding } from '../../shaders/template/rowStore.js';

/** Written only by `setMultiMeshRows` and `releaseMultiMeshRows`, which the drawing part calls. */
// eslint-disable-next-line no-restricted-syntax -- a removed geometry is collected with its entry
const texturesOf = new WeakMap<THREE.BufferGeometry, THREE.DataTexture>();

/**
 * Holds `rows` in `geometry`'s own row texture, as a MultiMesh owns its buffer (`mesh_storage.cpp:1543`).
 * @perFrame
 */
export function setMultiMeshRows(geometry: THREE.BufferGeometry, rows: Float32Array): void {
  const held = texturesOf.get(geometry);
  const texture = rowTextureHolding(new Uint32Array(rows.buffer, rows.byteOffset, rows.length), held);
  if (texture === held) return;
  held?.dispose();
  texturesOf.set(geometry, texture);
}

/** Frees `geometry`'s rows: three's node handler disposes a geometry it still draws, so the part frees it. */
export function releaseMultiMeshRows(geometry: THREE.BufferGeometry): void {
  texturesOf.get(geometry)?.dispose();
  texturesOf.delete(geometry);
}

/**
 * The row texture of the instances `host` draws, null for a draw of no instances.
 * @perFrame
 */
export function multiMeshRowsOf(host: THREE.Object3D): THREE.DataTexture | null {
  const geometry = (host as Partial<THREE.Mesh>).geometry;
  return (geometry && texturesOf.get(geometry)) ?? null;
}
