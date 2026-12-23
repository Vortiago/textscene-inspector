import type * as THREE from 'three';
import { perObject } from '@textscene/utils/perObject';
import type { Transform3D } from '../../../godot/math/transform3d';
import {
  bakedBoneScale,
  isGodotSceneRoot,
  isUnderGodotSkeleton,
} from '../../../resources/formats/glb/godotNodes';
import { firstWith } from '../../../utils/keyedLookup';
import { parentPathOf } from '../../../utils/nodePath';
import { flattenGlbObjects, glbRows, type GlbObjectEntry, type GlbRow } from './glbHierarchy';
import { bakedLocal } from './glbNodeTransform';
import { findGlbFrame } from './glbPathLookup';

/** Whether no object above that of `row` draws the bake for it. */
const holdsBake = ({ path, kind }: GlbRow) => kind === 'node' && parentPathOf(path) === null;

/** The path of the Skeleton3D that `row` is, or that its skinned mesh stands in. */
function skeletonPathOf({ path, kind, entry }: GlbRow): string | null {
  if (kind === 'skeleton') return path;
  return isUnderGodotSkeleton(entry.object) ? parentPathOf(path) : null;
}

/** A Skeleton3D at the root draws no bake, since each of its bones does (rootScale.ts). */
function bakeOf(row: GlbRow): number {
  const { root } = row.entry;
  const bake = bakedBoneScale(root);
  const skeleton = bake === 1 ? null : skeletonPathOf(row);
  const frame = skeleton === null ? null : findGlbFrame(flattenGlbObjects(root), skeleton);
  return frame?.entry.object === root ? 1 : bake;
}

/** The size a new parent of the object of `row` needs, for the object to keep its units there. */
export const bakeAbove = (row: GlbRow): number => (holdsBake(row) ? 1 : bakeOf(row));

const rowAt = firstWith((row: GlbRow) => row.path);

/** The size that gives a node the scene adds below the GLB node at `path` the units of the scene. */
export function sceneSizeBelow(entries: readonly GlbObjectEntry[], path: string): number {
  const row = rowAt(glbRows(entries), path);
  return row ? 1 / bakeOf(row) : 1;
}

/**
 * @canonical The local of a GLB node in the units its object draws in, under a baked root scale
 */
export const drawnLocalOf = (row: GlbRow, local: Transform3D): Transform3D =>
  bakedLocal(local, holdsBake(row), bakeOf(row));

/**
 * @canonical The local of a GLB node in Godot's units, from the one its object holds
 */
export const nodeLocalOf = (row: GlbRow, drawn: Transform3D): Transform3D =>
  bakedLocal(drawn, holdsBake(row), 1 / bakeOf(row));

/** How much a position and a scale of the node of `row` grow on its object. */
export function drawnFactorsOf(row: GlbRow): { position: number; scale: number } {
  const bake = bakeOf(row);
  return holdsBake(row) ? { position: 1, scale: bake } : { position: 1 / bake, scale: 1 };
}

const rowsByObject = perObject((entries: readonly GlbObjectEntry[]): ReadonlyMap<THREE.Object3D, GlbRow> => {
  const rows = new Map<THREE.Object3D, GlbRow>();
  for (const row of glbRows(entries)) if (row.transform) rows.set(row.transform, row);
  return rows;
});

/** The row of the GLB node whose transform `object` holds, or undefined for any other object. */
export function glbRowOf(object: THREE.Object3D): GlbRow | undefined {
  let root: THREE.Object3D | null = object;
  while (root && !isGodotSceneRoot(root)) root = root.parent;
  return root ? rowsByObject(flattenGlbObjects(root)).get(object) : undefined;
}
