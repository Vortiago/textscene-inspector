import * as THREE from 'three';
import { readBones, showRestOnlyOf } from '../../../nodes/3d/skeleton3d/readBones';
import { BonePoses } from '../../../nodes/3d/skeleton3d/skeletonPose';
import { overlayPropertyWrites } from '../../../parser/overridePropertyWrites';
import { glbJoints, writeGlbBonePoses } from './glbBonePoses';
import type { TscnNode } from '../../../parser/types';
import type { Node3DProperties } from '../../../nodes/base/node3d/types';
import { boneKeyOf } from '../../../nodes/3d/skeleton3d/boneTable';
import { restoreSnapshot, snapshotPose, type PoseSnapshot } from '../../animation/poseSnapshot';
import {
  godotNodePaths,
  importedBoneTables,
  setBoneContentBase,
} from '../../../resources/formats/glb/godotNodes';
import { boolSlotValue } from '../../../godot/variant/variantBool.js';
import { decomposeForR3F } from '../../nodeTransform';
import type { GlbObjectEntry } from './glbHierarchy';
import { writeNodeTransform } from './glbNodeTransform';
import { relativeTo } from '../../../utils/nodePath';
import { warnOnce } from '../../../utils/warnOnce';
import { glbFrames, type GlbFrame } from './glbPathLookup';

const UNREAD_PROPERTIES: Readonly<Record<GlbFrame['kind'], readonly string[]>> = {
  skeleton: ['motion_scale'],
  boneAttachment: ['bone_name', 'bone_idx', 'override_pose', 'use_external_skeleton', 'external_skeleton'],
};

// eslint-disable-next-line no-restricted-syntax -- edits restore the previous pose before applying new writes
const imported = new WeakMap<THREE.Object3D, PoseSnapshot[][]>();

function resetGlbBonePoses(root: THREE.Object3D): void {
  const previous = imported.get(root);
  if (!previous) return;
  for (const snapshots of previous) {
    restoreSnapshot(snapshots);
    for (const { object } of snapshots) {
      object.updateMatrix = THREE.Object3D.prototype.updateMatrix;
      object.updateMatrix();
      setBoneContentBase(object);
    }
  }
  imported.delete(root);
}

export function applyGlbSkeletonOverrides(
  root: THREE.Object3D,
  entries: readonly GlbObjectEntry[],
  overrides: readonly TscnNode[],
  pathOf: (override: TscnNode) => string | undefined
): void {
  const tables = importedBoneTables(root);
  if (!tables) return;
  resetGlbBonePoses(root);
  const writes = new Map<string, TscnNode['rawProperties']>();
  for (const override of overrides) {
    const path = pathOf(override);
    if (!path || !tables.has(path)) continue;
    const raw = override.rawProperties;
    if (raw.show_rest_only === undefined && !Object.keys(raw).some(boneKeyOf)) continue;
    const held = writes.get(path);
    writes.set(path, held ? overlayPropertyWrites(held, raw) : raw);
  }
  if (!writes.size) return;
  const snapshots: PoseSnapshot[][] = [];
  for (const [path, raw] of writes) {
    const joints = glbJoints(entries).get(path);
    if (!joints) continue;
    const bones = tables.get(path)!;
    const poses = new BonePoses(readBones(raw, bones), showRestOnlyOf(raw));
    snapshots.push(snapshotPose(joints));
    writeGlbBonePoses(joints, bones, poses);
  }
  imported.set(root, snapshots);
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
  if (frame.kind === 'boneAttachment') {
    warnOnce(
      entries,
      `${frame.path}\0transform`,
      `[glbFrameOverrides] "${frame.path}" sets transform, which Godot replaces with the pose of its bone (bone_attachment_3d.cpp:311): it is ignored`
    );
    return false;
  }
  // A Skeleton3D with no root bone in this GLB has no group to move.
  if (!frame.group) return false;
  writeNodeTransform(frame.group, decomposeForR3F(transform));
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
  for (const key of Object.keys(override.rawProperties)) {
    if (!UNREAD_PROPERTIES[frame.kind].includes(key)) continue;
    const issue = frame.kind === 'skeleton' ? 1035 : 980;
    warnOnce(
      entries,
      `${frame.path}\0${key}`,
      `[glbFrameOverrides] "${frame.path}" sets ${key}, which the previewer does not drive yet (#${issue}): it is ignored`
    );
  }
}
