import type * as THREE from 'three';
import { perObject } from '@textscene/utils/perObject';
import { boolSlotValue } from '../../../godot/variant/variantBool.js';
import type { TscnNode } from '../../../parser/types';
import { leavePlacedMeshSpace, setPlacedMeshSpace } from '../../../resources/formats/glb/skinnedMeshSpace';
import { sameElements } from '../../../utils/sameElements';
import { SpaceAnchoredObject } from '../../SpaceAnchoredObject';
import { move } from './glbBonePoses';
import { glbRows, type GlbObjectEntry, type GlbRow } from './glbHierarchy';
import { glbOverridePath, isApplicableGlbOverride } from './glbNodeOverrides';
import { forgetSkinnedBounds } from './glbNodeTransform';
import { bakeAbove } from './glbNodeUnits';

/** What {@link anchorTopLevelNodes} did to one GLB. */
interface Anchors {
  /** The rows the last call stood in world space. A release keeps them for the next call to compare. */
  rows: readonly GlbRow[];
  /** The steps that undo the call. A release runs and clears them. */
  readonly waysBack: (() => void)[];
}

const NO_ROWS: readonly GlbRow[] = [];
const anchorsOf = perObject((_: readonly GlbObjectEntry[]): Anchors => ({ rows: NO_ROWS, waysBack: [] }));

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

function topLevelRows(entries: readonly GlbObjectEntry[], overrides: readonly TscnNode[]): readonly GlbRow[] {
  const paths = topLevelPaths(overrides);
  if (!paths.size) return NO_ROWS;
  return glbRows(entries).filter(({ path, transform }) => transform && paths.has(path));
}

/** Puts each node back below its own parent, where the edits of a skeleton look for it. */
export function releaseTopLevelNodes(entries: readonly GlbObjectEntry[]): void {
  const { waysBack } = anchorsOf(entries);
  while (waysBack.length) waysBack.pop()!();
}

/** Stands each node whose heading sets `top_level` in world space. Call `releaseTopLevelNodes` first. */
export function anchorTopLevelNodes(
  entries: readonly GlbObjectEntry[],
  overrides: readonly TscnNode[],
  worldRoot: THREE.Object3D | null
): void {
  const anchors = anchorsOf(entries);
  const rows = topLevelRows(entries, overrides);
  for (const row of rows) anchor(row.transform!, bakeAbove(row), worldRoot, anchors.waysBack);
  if (!sameElements(rows, anchors.rows)) forgetSkinnedBounds(entries);
  anchors.rows = rows;
}

function anchor(
  target: THREE.Object3D,
  size: number,
  worldRoot: THREE.Object3D | null,
  waysBack: (() => void)[]
): void {
  const space = new SpaceAnchoredObject(worldRoot);
  space.scale.setScalar(size);
  target.parent!.add(space);
  waysBack.push(
    () => space.removeFromParent(),
    () => leavePlacedMeshSpace(target, space)
  );
  move(target, space, waysBack);
  setPlacedMeshSpace(target, space);
}
