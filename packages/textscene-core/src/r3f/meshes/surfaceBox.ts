import type * as THREE from 'three';
import { surfaceBoxEnd } from '../../godot/math/aabb.js';

/**
 * Writes the box of the mesh surface `geometry` holds. False while it holds no vertices.
 * @canonical The box of a mesh surface as the rendering server holds it
 * @perFrame
 */
export function writeSurfaceBox(geometry: THREE.BufferGeometry, target: THREE.Box3): boolean {
  if (!geometry.getAttribute('position')) return false;
  if (!geometry.boundingBox) geometry.computeBoundingBox();
  const { min, max } = target.copy(geometry.boundingBox!);
  if (target.isEmpty()) return false;
  max.set(surfaceBoxEnd(min.x, max.x), surfaceBoxEnd(min.y, max.y), surfaceBoxEnd(min.z, max.z));
  return true;
}
