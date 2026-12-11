import type * as THREE from 'three';

type Attribute = THREE.BufferAttribute | THREE.InterleavedBufferAttribute;

/** three's typings list only the shape attributes its own renderer reads; `clone` copies every one. */
type ShapeAttributes = Record<string, Attribute[] | undefined>;

/** Gives `geometry`'s blend shapes their tangents, each an offset from the base's, as three holds glTF's shapes. */
export function setShapeTangents(geometry: THREE.BufferGeometry, offsets: Attribute[]): void {
  (geometry.morphAttributes as ShapeAttributes)['tangent'] = offsets;
}

/** Each blend shape's tangent offsets, or undefined for a surface whose shapes keep its tangents. */
export function shapeTangentsOf(geometry: THREE.BufferGeometry): Attribute[] | undefined {
  return (geometry.morphAttributes as ShapeAttributes)['tangent'];
}
