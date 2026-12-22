import { perObject } from '@textscene/utils/perObject';
import type * as THREE from 'three';

/** Each group's index, built again when groups are added or removed. */
const groupIndexes = perObject(
  (groups: readonly THREE.GeometryGroup[]) => new Map(groups.map((group, index) => [group, index])),
  /** @perFrame */
  { stamp: (groups) => groups.length }
);

/**
 * One lookup, not a scan: a mesh of G surfaces would scan G groups for each of its G draws.
 *
 * @canonical The index of a geometry group among its geometry's groups
 * @perFrame
 */
export function surfaceIndexOf(groups: readonly THREE.GeometryGroup[], group: THREE.GeometryGroup): number {
  const index = groupIndexes(groups).get(group);
  // A reorder keeps the length, so the kept index holds only while its place still holds the group.
  return index !== undefined && groups[index] === group ? index : groups.indexOf(group);
}
