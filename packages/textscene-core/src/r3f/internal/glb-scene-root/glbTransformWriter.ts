import type * as THREE from 'three';
import { perObject } from '@textscene/utils/perObject';
import { sameTransform3D, type Transform3D } from '../../../godot/math/transform3d';
import type { Node3DProperties } from '../../../nodes/base/node3d/types';
import type { TscnNode } from '../../../parser/types';
import { godotScene, localParts } from '../../../resources/formats/glb/godotNodes';
import { declaredPoses } from '../../animation/declaredPose';
import { decomposeForR3F, type NodeTransformParts } from '../../nodeTransform';
import { prepareGlbJoints } from './glbBonePoses';
import { glbRows, type GlbObjectEntry } from './glbHierarchy';
import type { GlbNodeMoves } from './glbNodeMoves';
import { glbOverridePath, isApplicableGlbOverride } from './glbNodeOverrides';
import { writeNodeTransform } from './glbNodeTransform';
import { drawnLocalOf } from './glbNodeUnits';

/** The import pose of each node of one glTF file, read from its first clone before a mixer can move it. */
const importPoses = perObject(() => new Map<string, NodeTransformParts>());

function importPosesOf(entries: readonly GlbObjectEntry[]): ReadonlyMap<string, NodeTransformParts> {
  const poses = importPoses(godotScene(entries[0]!.root));
  if (poses.size) return poses;
  // Split each joint from its content first, so that each holds a pose of its own.
  prepareGlbJoints(entries);
  for (const { path, transform } of glbRows(entries)) if (transform) poses.set(path, localParts(transform));
  return poses;
}

/** The local each object holds in place of its import pose. Only {@link writeGlbTransforms} writes it. */
const writtenLocals = perObject((_: readonly GlbObjectEntry[]) => new Map<THREE.Object3D, Transform3D>());

function overrideTransforms(overrides: readonly TscnNode[]): ReadonlyMap<string, Transform3D> {
  const transforms = new Map<string, Transform3D>();
  for (const override of overrides) {
    const { transform } = override.properties as Node3DProperties;
    if (transform && isApplicableGlbOverride(override)) transforms.set(glbOverridePath(override), transform);
  }
  return transforms;
}

/** Writes each node's relay, else its last heading, else its import pose, and nothing for an equal value. */
export function writeGlbTransforms(
  entries: readonly GlbObjectEntry[],
  overrides: readonly TscnNode[],
  moves: GlbNodeMoves
): void {
  if (!entries.length) return;
  const imports = importPosesOf(entries);
  const written = writtenLocals(entries);
  if (!overrides.length && !moves.size && !written.size) return;
  const headings = overrideTransforms(overrides);
  let hasMoved = false;
  for (const row of glbRows(entries)) {
    const { path, transform: target } = row;
    if (!target) continue;
    const move = moves.get(path);
    const local = move?.local ?? headings.get(path);
    const held = written.get(target);
    const isHeld = local && held ? sameTransform3D(local, held) : local === held;
    // A relay on a bone returns the node to its declared pose, so an import pose is declared too.
    if (isHeld && (!move?.isCarried || declaredPoses.has(target))) continue;
    if (local) written.set(target, local);
    else written.delete(target);
    writeNodeTransform(target, local ? decomposeForR3F(drawnLocalOf(row, local)) : imports.get(path)!);
    hasMoved = true;
  }
  if (hasMoved) forgetSkinnedBounds(entries);
}

/** three computes these bounds once, in the world space of the bones (SkinnedMesh.js:138). */
function forgetSkinnedBounds(entries: readonly GlbObjectEntry[]): void {
  for (const { object } of entries) {
    if ('isSkinnedMesh' in object) Object.assign(object, { boundingSphere: null, boundingBox: null });
  }
}
