import * as THREE from 'three';
import { FLOATS_PER_VERTEX } from '../../godot/math/vector.js';

function isFinitePrimitive(positions: Float32Array, start: number, end: number): boolean {
  for (let i = start; i < end; i += 1) if (!Number.isFinite(positions[i])) return false;
  return true;
}

/** The first float of each primitive whose vertices are all finite. */
function finiteStarts(positions: Float32Array, floatsPerPrimitive: number): number[] {
  const starts: number[] = [];
  for (let start = 0; start < positions.length; start += floatsPerPrimitive) {
    if (isFinitePrimitive(positions, start, start + floatsPerPrimitive)) starts.push(start);
  }
  return starts;
}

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
  const starts = finiteStarts(positions, floatsPerPrimitive);
  if (starts.length === 0) return null;
  const keptOf = (array: Float32Array) => {
    if (starts.length * floatsPerPrimitive === array.length) return array;
    const kept = new Float32Array(starts.length * floatsPerPrimitive);
    starts.forEach((start, index) =>
      kept.set(array.subarray(start, start + floatsPerPrimitive), index * floatsPerPrimitive)
    );
    return kept;
  };
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(keptOf(positions), FLOATS_PER_VERTEX));
  if (colors) geometry.setAttribute('color', new THREE.BufferAttribute(keptOf(colors), FLOATS_PER_VERTEX));
  return geometry;
}
