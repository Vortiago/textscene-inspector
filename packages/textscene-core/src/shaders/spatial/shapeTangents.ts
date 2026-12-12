import type * as THREE from 'three';

type Attribute = THREE.BufferAttribute | THREE.InterleavedBufferAttribute;

/** three's typings list only the shape attributes its own renderer reads; `clone` copies every one. */
type ShapeAttributes = Record<string, Attribute[] | undefined>;

/** Each held as `morphTargetsRelative` holds the surface's other shapes: an offset, or whole. */
export function setShapeTangents(geometry: THREE.BufferGeometry, tangents: Attribute[]): void {
  (geometry.morphAttributes as ShapeAttributes)['tangent'] = tangents;
}

/** Each blend shape's tangents, or undefined for a surface whose shapes keep its tangents. */
export function shapeTangentsOf(geometry: THREE.BufferGeometry): Attribute[] | undefined {
  return (geometry.morphAttributes as ShapeAttributes)['tangent'];
}
