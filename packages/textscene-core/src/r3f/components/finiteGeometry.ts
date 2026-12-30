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
  const isKept = (_: number, index: number) => {
    const start = index - (index % floatsPerPrimitive);
    return positions.subarray(start, start + floatsPerPrimitive).every(Number.isFinite);
  };
  const kept = positions.every(Number.isFinite) ? positions : positions.filter(isKept);
  if (kept.length === 0) return null;
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(kept, FLOATS_PER_VERTEX));
  if (colors) {
    const keptColors = kept === positions ? colors : colors.filter(isKept);
    geometry.setAttribute('color', new THREE.BufferAttribute(keptColors, FLOATS_PER_VERTEX));
  }
  return geometry;
}
