import * as THREE from 'three';
import { FLOATS_PER_VERTEX } from '../../godot/math/vector.js';

/**
 * Godot draws no pixel of a primitive with an `inf` or `nan` vertex, and three.js cannot bound one.
 *
 * @canonical The geometry of the line or triangle vertices that no non-finite vertex spoils, or null for none
 */
export function finiteGeometry(
  positions: Float32Array,
  floatsPerPrimitive: number,
  colors?: Float32Array
): THREE.BufferGeometry | null {
  const primitiveAt = (index: number) => Math.floor(index / floatsPerPrimitive);
  const spoilt = new Set<number>();
  positions.forEach((value, index) => {
    if (!Number.isFinite(value)) spoilt.add(primitiveAt(index));
  });
  const withoutSpoilt = (array: Float32Array) =>
    spoilt.size === 0 ? array : array.filter((_, index) => !spoilt.has(primitiveAt(index)));

  const kept = withoutSpoilt(positions);
  if (kept.length === 0) return null;
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(kept, FLOATS_PER_VERTEX));
  if (colors) {
    geometry.setAttribute('color', new THREE.BufferAttribute(withoutSpoilt(colors), FLOATS_PER_VERTEX));
  }
  return geometry;
}
