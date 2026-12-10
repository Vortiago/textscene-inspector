import type * as THREE from 'three';

/** Written only by `setMultiMeshRows`, at each write of the instances. A released geometry is collected. */
// eslint-disable-next-line no-restricted-syntax -- a removed geometry is collected with its entry
const rowsOf = new WeakMap<THREE.BufferGeometry, Uint32Array>();

/** Holds `rows` as `geometry`'s, the words a new array of a later write replaces. */
export function setMultiMeshRows(geometry: THREE.BufferGeometry, rows: Float32Array): void {
  rowsOf.set(geometry, new Uint32Array(rows.buffer, rows.byteOffset, rows.length));
}

/**
 * The rows `host` draws, null for a draw of no instances.
 * @perFrame
 */
export function multiMeshRowsOf(host: THREE.Object3D): Uint32Array | null {
  const geometry = (host as Partial<THREE.Mesh>).geometry;
  return (geometry && rowsOf.get(geometry)) ?? null;
}
