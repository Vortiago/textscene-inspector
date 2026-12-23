import { SpaceAnchoredObject } from '../../SpaceAnchoredObject';
import type * as THREE from 'three';
import { standaloneSeats, type GlbFrameSeats } from './glbFrameSeats';
import { BonePoses } from '../../../nodes/3d/skeleton3d/skeletonPose';
import { transform3DToMatrix } from '../../nodeTreeTransforms';
import { move, prepareGlbJoints, bindGlbJoints, writeGlbBonePoses } from './glbBonePoses';
import type { TscnNode } from '../../../parser/types';
import {
  godotJoint,
  godotBoneRest,
  bakedBoneScale,
  importedBoneTables,
} from '../../../resources/formats/glb/godotNodes';
import type { GlbObjectEntry } from './glbHierarchy';
import { bakedLocal } from './glbNodeTransform';
import { findGlbFrame } from './glbPathLookup';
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
  prepared.seated.clear();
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
    prepared.seated.set(path, { local: seat.local, write });
    if (seat.rider && seat.rider.bone >= 0) prepared.riders.set(seat.rider, write);
    restores.push(() => {
      group.matrixAutoUpdate = auto;
      group.matrix.copy(held);
      group.matrixWorldNeedsUpdate = true;
    });
  }
  if (restores.length) poseRestores.set(root, restores);
}
