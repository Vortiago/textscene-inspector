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
import { findGlbFrame, glbFrames, type GlbFrame } from './glbPathLookup';
import { firstWith } from '../../../utils/keyedLookup';

const jointOfBone = firstWith((joint: { index: number; target: THREE.Object3D }) => joint.index);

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
  prepared.bound.clear();
  prepared.riders.clear();
  for (const object of prepared.content) resetBoneContent(object);
  if (!scene && !overrides.length) return;
  const { poses, seats } = scene ?? standaloneSeats(root, overrides);
  const restores: Array<() => void> = [];
  for (const [path, rig] of poses) {
    const frame = findGlbFrame(entries, path);
    if (!frame) continue;
    const pose = new BonePoses(rig.bones, rig.showRestOnly);
    const joints = bindGlbJoints(prepared, frame, tables.get(path)!, pose, restores);
    writeGlbBonePoses(joints, pose);
    prepared.bound.set(path, joints);
  }
  for (const [path, seat] of seats) {
    const frame = findGlbFrame(entries, path);
    const group = frame?.group;
    if (!frame || !group) continue;
    const object = frame.entry.object;
    const joint = godotJoint(object)!;
    const joints = prepared.bound.get(joint.skeleton) ?? prepared.bySkeleton.get(joint.skeleton);
    const target = joints && jointOfBone(joints, seat.bone)?.target;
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
    const bake = bakedBoneScale(root);
    const write = (local: typeof seat.local) => {
      group.matrix.copy(transform3DToMatrix(bakedLocal(local, top, bake)));
      group.matrixWorldNeedsUpdate = true;
    };
    write(seat.local);
    if (seat.rider && seat.rider.bone >= 0) prepared.riders.set(seat.rider, write);
    restores.push(() => {
      group.matrixAutoUpdate = auto;
      group.matrix.copy(held);
      group.matrixWorldNeedsUpdate = true;
    });
  }
  if (restores.length) poseRestores.set(root, restores);
}

export function applyGlbFrameOverride(
  entries: readonly GlbObjectEntry[],
  frame: GlbFrame,
  override: TscnNode
): boolean {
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
