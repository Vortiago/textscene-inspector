import type * as THREE from 'three';
import { OverlaySeat, SpaceAnchoredObject } from '../SpaceAnchoredObject.js';

/** The path of the innermost node around `object`. An overlay belongs to the node of its seat. */
export function resolvePathFromObject(
  object: THREE.Object3D | null | undefined,
  objectPathMap: WeakMap<THREE.Object3D, string>
): string | null {
  let current: THREE.Object3D | null | undefined = object;
  while (current) {
    const path = objectPathMap.get(current);
    if (path !== undefined) return path;
    current = seatOf(current) ?? current.parent;
  }
  return null;
}

const seatOf = (object: THREE.Object3D) =>
  object instanceof SpaceAnchoredObject && object.space instanceof OverlaySeat ? object.space : null;
