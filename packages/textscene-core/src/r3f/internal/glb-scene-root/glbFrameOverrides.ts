import { SpaceAnchoredObject } from '../../SpaceAnchoredObject';
import type * as THREE from 'three';
import { standaloneSeats, type GlbFrameSeats } from './glbFrameSeats';
import { BonePoses } from '../../../nodes/3d/skeleton3d/skeletonPose';
import { transform3DToMatrix } from '../../nodeTreeTransforms';
import { move, prepareGlbJoints, bindGlbJoints, writeGlbBonePoses } from './glbBonePoses';
import type { TscnNode } from '../../../parser/types';
import type { Node3DProperties } from '../../../nodes/base/node3d/types';
import {
  godotJoint,
  godotBoneRest,
  bakedBoneScale,
  godotNodePaths,
  importedBoneTables,
} from '../../../resources/formats/glb/godotNodes';
import { boolSlotValue } from '../../../godot/variant/variantBool.js';
import { decomposeForR3F } from '../../nodeTransform';
import type { GlbObjectEntry } from './glbHierarchy';
import { bakedLocal, resetBoneContent, writeNodeTransform } from './glbNodeTransform';
import { relativeTo } from '../../../utils/nodePath';
import { warnOnce } from '../../../utils/warnOnce';
import { findGlbFrame, glbFrames, type GlbFrame } from './glbPathLookup';

// eslint-disable-next-line no-restricted-syntax -- applyGlbSkeletonOverrides stores each edit until resetGlbBonePoses restores and clears it
const poseRestores = new WeakMap<THREE.Object3D, Array<() => void>>();

function resetGlbBonePoses(root: THREE.Object3D): void {
  const previous = poseRestores.get(root);
  if (!previous) return;
  for (const reset of previous.reverse()) reset();
  poseRestores.delete(root);
}

export function applyGlbSkeletonOverrides(
  root: THREE.Object3D,
  entries: readonly GlbObjectEntry[],
  overrides: readonly TscnNode[],
  scene?: GlbFrameSeats,
  worldRoot: THREE.Object3D | null = null
): void {
  const tables = importedBoneTables(root);
  if (!tables) return;
  resetGlbBonePoses(root);
  const prepared = prepareGlbJoints(entries);
  for (const object of prepared.content) resetBoneContent(object);
  if (!scene && !overrides.length) return;
  const { poses, seats } = scene ?? standaloneSeats(root, overrides);
  const restores: Array<() => void> = [];
  const jointsByPath = new Map<string, ReturnType<typeof bindGlbJoints>>(prepared.bySkeleton);
  for (const [path, rig] of poses) {
    const frame = findGlbFrame(entries, path);
    if (!frame) continue;
    const pose = new BonePoses(rig.bones, rig.showRestOnly);
    const joints = bindGlbJoints(prepared, frame, tables.get(path)!, pose, restores);
    writeGlbBonePoses(joints, pose);
    jointsByPath.set(path, joints);
  }
  const jointsByBone = new Map([...jointsByPath].map(([path, joints]) => [path, firstByIndex(joints)]));
  for (const [path, seat] of seats) {
    const frame = findGlbFrame(entries, path);
    const group = frame?.group;
    if (!frame || !group) continue;
    const object = frame.entry.object;
    const joint = godotJoint(object)!;
    const target = jointsByBone.get(joint.skeleton)?.get(seat.bone)?.target;
    if (target === group.parent) continue;
    const skeleton = findGlbFrame(entries, joint.skeleton)!;
    // The content of a promoted mesh is a sibling of the empty group until a setter moves the group.
    if (godotBoneRest(object) && object.parent === group.parent) move(object, group, restores);
    if (seat.topLevel) {
      // Anchoring avoids inverting a skeleton with zero scale.
      const anchor = new SpaceAnchoredObject(worldRoot);
      skeleton.host.add(anchor);
      restores.push(() => anchor.removeFromParent());
      move(group, anchor, restores);
    } else move(group, target ?? skeleton.host, restores);
    if (target) continue;
    const auto = group.matrixAutoUpdate;
    const held = group.matrix.clone();
    group.matrixAutoUpdate = false;
    const top = seat.topLevel || skeleton.entry.object === root;
    group.matrix.copy(transform3DToMatrix(bakedLocal(seat.local, top, bakedBoneScale(root))));
    group.matrixWorldNeedsUpdate = true;
    restores.push(() => {
      group.matrixAutoUpdate = auto;
      group.matrix.copy(held);
      group.matrixWorldNeedsUpdate = true;
    });
  }
  if (restores.length) poseRestores.set(root, restores);
}

/** The first of `items` at each `index`, as `find` answers. */
function firstByIndex<T extends { readonly index: number }>(items: readonly T[]): Map<number, T> {
  const first = new Map<number, T>();
  for (const item of items) if (!first.has(item.index)) first.set(item.index, item);
  return first;
}

/**
 * Writes the properties of `override` on `frame`, and warns for the ones nothing reads. Returns
 * whether it wrote a transform.
 */
export function applyGlbFrameOverride(
  entries: readonly GlbObjectEntry[],
  frame: GlbFrame,
  override: TscnNode
): boolean {
  warnUnreadProperties(entries, frame, override);
  if (boolSlotValue(override.rawProperties.visible) === false) {
    for (const object of objectsBelowFrame(entries, frame)) object.visible = false;
  }
  const transform = (override.properties as Node3DProperties).transform;
  if (!transform) return false;
  // The attachment setters run with the skeleton edits, since heading order can change the pose.
  if (frame.kind === 'boneAttachment') return false;
  // A Skeleton3D with no root bone in this GLB has no group to move.
  if (!frame.group) return false;
  const bake = frame.entry.object === frame.entry.root ? 1 : bakedBoneScale(frame.entry.root);
  writeNodeTransform(frame.group, decomposeForR3F(bakedLocal(transform, false, bake)));
  return true;
}

/**
 * What hiding `frame` hides: its group, which holds the root bones or what hangs on the bone, and
 * every object that stands for a node below it, such as a skinned mesh the group does not hold.
 */
function objectsBelowFrame(entries: readonly GlbObjectEntry[], frame: GlbFrame): THREE.Object3D[] {
  const nodes = entries
    .filter(({ object }) => godotNodePaths(object).some((path) => relativeTo(frame.path, path) !== undefined))
    .map(({ object }) => object);
  return frame.group ? [frame.group, ...nodes] : nodes;
}

/** A frame of the GLB with the objects its `visible` governs, as {@link objectsBelowFrame} lists them. */
export interface FrameMembers {
  frame: GlbFrame;
  below: readonly THREE.Object3D[];
}

/**
 * Each Skeleton3D and BoneAttachment3D of the GLB with the objects below it. The GLB root hides
 * them in turn, since a frame's `visible` and the `visible` of a node below it both apply.
 *
 * @canonical The Skeleton3D and BoneAttachment3D groups of an instanced GLB, with what each hides
 */
export function frameMembers(entries: readonly GlbObjectEntry[]): FrameMembers[] {
  return glbFrames(entries).map((frame) => ({ frame, below: objectsBelowFrame(entries, frame) }));
}

function warnUnreadProperties(entries: readonly GlbObjectEntry[], frame: GlbFrame, override: TscnNode): void {
  if (frame.kind !== 'skeleton' || override.rawProperties.motion_scale === undefined) return;
  warnOnce(
    entries,
    `${frame.path}\0motion_scale`,
    `[glbFrameOverrides] "${frame.path}" sets motion_scale, which the previewer does not drive yet (#1039 for imported bone tracks, #1035 for native tracks)`
  );
}
