import * as THREE from 'three';
import { perObject } from '@textscene/utils/perObject';
import { fullIndexCount } from '../../meshes/surfaceLods.js';
import { usedVertices, type UsedVertices } from './usedVertices.js';

interface PrimitiveBounds {
  /** Null if every vertex belongs to this primitive. */
  subset?: Int32Array | null;
  box?: THREE.Box3;
}

const boundsOf = perObject((_geometry: THREE.BufferGeometry): PrimitiveBounds => ({}));

/**
 * LOD generation supplies its selection. Imports with LODs off find it on the first bounds read.
 * @canonical The subset of a GLB position accessor that contributes to a primitive's bounds
 */
export function primitiveVertexSubset(
  geometry: THREE.BufferGeometry,
  kept?: UsedVertices
): Int32Array | null {
  const bounds = boundsOf(geometry);
  if (bounds.subset !== undefined) return bounds.subset;
  const index = geometry.getIndex();
  const positions = geometry.getAttribute('position');
  if (!index || !positions) {
    bounds.subset = null;
    return null;
  }
  const count = positions.count;
  // gltf_document.cpp:1496-1515
  const used = kept ?? usedVertices(index.array.subarray(0, fullIndexCount(geometry)), count);
  bounds.subset = used.sources.length === count ? null : used.sources;
  return bounds.subset;
}

/** @canonical A rigid GLB primitive's box, including its blend shapes */
export function primitiveBox(geometry: THREE.BufferGeometry): THREE.Box3 {
  const bounds = boundsOf(geometry);
  if (bounds.box) return bounds.box;
  const subset = primitiveVertexSubset(geometry);
  if (!subset) {
    if (!geometry.boundingBox) geometry.computeBoundingBox();
    return geometry.boundingBox!;
  }
  const position = geometry.getAttribute('position');
  const targets = geometry.morphAttributes.position ?? [];
  const box = new THREE.Box3();
  const point = new THREE.Vector3();
  const shape = new THREE.Vector3();
  for (const i of subset) {
    box.expandByPoint(point.fromBufferAttribute(position, i));
    // rendering_server.cpp:1326
    for (const target of targets) {
      shape.fromBufferAttribute(target, i);
      if (geometry.morphTargetsRelative) shape.add(point);
      box.expandByPoint(shape);
    }
  }
  bounds.box = box;
  return box;
}
