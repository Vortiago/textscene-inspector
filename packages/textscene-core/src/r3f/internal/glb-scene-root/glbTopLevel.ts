import type * as THREE from 'three';
import { perObject } from '@textscene/utils/perObject';
import { boolSlotValue } from '../../../godot/variant/variantBool.js';
import type { TscnNode } from '../../../parser/types';
import { setPlacedMeshSpace } from '../../../resources/formats/glb/skinnedMeshSpace';
import { SpaceAnchoredObject } from '../../SpaceAnchoredObject';
import { move } from './glbBonePoses';
import { glbRows, type GlbObjectEntry } from './glbHierarchy';
import { glbOverridePath, isApplicableGlbOverride } from './glbNodeOverrides';
import { bakeAbove } from './glbNodeUnits';

/** The way back of each node {@link anchorTopLevelNodes} put in world space. A release runs and clears it. */
const waysBack = perObject((_: readonly GlbObjectEntry[]): (() => void)[] => []);

function topLevelPaths(overrides: readonly TscnNode[]): ReadonlySet<string> {
  const paths = new Set<string>();
  for (const override of overrides) {
    const { top_level } = override.rawProperties;
    if (top_level === undefined || !isApplicableGlbOverride(override)) continue;
    if (boolSlotValue(top_level)) paths.add(glbOverridePath(override));
    else paths.delete(glbOverridePath(override));
  }
  return paths;
}

/** Puts each node back below its own parent, where the edits of a skeleton look for it. */
export function releaseTopLevelNodes(entries: readonly GlbObjectEntry[]): void {
  const ways = waysBack(entries);
  while (ways.length) ways.pop()!();
}

/** Stands each node whose heading sets `top_level` in world space. A release comes first. */
export function anchorTopLevelNodes(
  entries: readonly GlbObjectEntry[],
  overrides: readonly TscnNode[],
  worldRoot: THREE.Object3D | null
): void {
  const paths = topLevelPaths(overrides);
  if (!paths.size) return;
  const ways = waysBack(entries);
  for (const row of glbRows(entries)) {
    if (row.transform && paths.has(row.path)) anchor(row.transform, bakeAbove(row), worldRoot, ways);
  }
}

function anchor(
  target: THREE.Object3D,
  size: number,
  worldRoot: THREE.Object3D | null,
  ways: (() => void)[]
): void {
  const space = new SpaceAnchoredObject(worldRoot);
  space.scale.setScalar(size);
  target.parent!.add(space);
  ways.push(
    () => space.removeFromParent(),
    () => setPlacedMeshSpace(target, null)
  );
  move(target, space, ways);
  setPlacedMeshSpace(target, space);
}
