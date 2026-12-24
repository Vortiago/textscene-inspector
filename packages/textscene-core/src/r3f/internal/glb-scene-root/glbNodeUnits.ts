import type * as THREE from 'three';
import { perObject } from '@textscene/utils/perObject';
import type { Transform3D } from '../../../godot/math/transform3d';
import {
  bakedBoneScale,
  isGodotSceneRoot,
  isUnderGodotSkeleton,
} from '../../../resources/formats/glb/godotNodes';
import { parentPathOf } from '../../../utils/nodePath';
import { flattenGlbObjects, glbRowAt, glbRows, type GlbObjectEntry, type GlbRow } from './glbHierarchy';
import { bakedLocal } from './glbNodeTransform';
import { findGlbFrame } from './glbPathLookup';

/** Whether the object of `row` carries the bake in its own basis. */
const holdsBake = ({ path, kind }: GlbRow) => kind === 'node' && parentPathOf(path) === null;

/** The path of the Skeleton3D that `row` is, or that its skinned mesh stands in. */
function skeletonPathOf({ path, kind, entry }: GlbRow): string | null {
  if (kind === 'skeleton') return path;
  return isUnderGodotSkeleton(entry.object) ? parentPathOf(path) : null;
}

/** A Skeleton3D directly below the GLB root draws no bake, since each of its bones does (rootScale.ts). */
function bakeOf(row: GlbRow): number {
  const { root } = row.entry;
  const bake = bakedBoneScale(root);
  const skeleton = bake === 1 ? null : skeletonPathOf(row);
  const frame = skeleton === null ? null : findGlbFrame(flattenGlbObjects(root), skeleton);
  return frame?.entry.object === root ? 1 : bake;
}

/** The scale a new parent of the object of `row` needs, so the object keeps its units. */
export const bakeAbove = (row: GlbRow): number => (holdsBake(row) ? 1 : bakeOf(row));

/** @canonical The scale that gives a node the scene adds below an imported node the units of the scene */
export function sceneSizeBelow(entries: readonly GlbObjectEntry[], path: string): number {
  const row = glbRowAt(glbRows(entries), path);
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

/** The factors from a node's own position and scale to those its object draws. */
export function drawnFactorsOf(row: GlbRow): { position: number; scale: number } {
  const bake = bakeOf(row);
  return holdsBake(row) ? { position: 1, scale: bake } : { position: 1 / bake, scale: 1 };
}

const rowsByObject = perObject((entries: readonly GlbObjectEntry[]): ReadonlyMap<THREE.Object3D, GlbRow> => {
  const rows = new Map<THREE.Object3D, GlbRow>();
  for (const row of glbRows(entries)) {
    const object = row.transform ?? row.object;
    if (row.transform || !rows.has(object)) rows.set(object, row);
  }
  return rows;
});

function rowDrawnBy(object: THREE.Object3D): GlbRow | undefined {
  let root: THREE.Object3D | null = object;
  while (root && !isGodotSceneRoot(root)) root = root.parent;
  return root ? rowsByObject(flattenGlbObjects(root)).get(object) : undefined;
}

/** The row of the GLB node whose transform `object` holds, or undefined for any other object. */
export function glbRowOf(object: THREE.Object3D): GlbRow | undefined {
  const row = rowDrawnBy(object);
  return row?.transform ? row : undefined;
}

/** From the basis `object` draws to the basis of its node, which no baked root scale of a GLB reaches. */
export function nodeBasisScale(object: THREE.Object3D): number {
  const row = rowDrawnBy(object);
  return row ? 1 / bakeOf(row) : 1;
}
