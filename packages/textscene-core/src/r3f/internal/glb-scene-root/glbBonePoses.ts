import * as THREE from 'three';
import { perObject } from '@textscene/utils/perObject';
import type { Bone, BonePoses } from '../../../nodes/3d/skeleton3d/skeletonPose';
import {
  frameGroupPath,
  godotJoint,
  isUnderGodotSkeleton,
  localParts,
  setBoneContentSeparated,
} from '../../../resources/formats/glb/godotNodes';
import { applyNodeTransform, applyPlacedLocal } from '../../nodeTransform';
import type { GlbFrame } from './glbPathLookup';
import type { GlbObjectEntry } from './glbHierarchy';

type ImportedJoint = { object: THREE.Object3D; index: number };

const glbJoints = perObject((entries: readonly GlbObjectEntry[]) => {
  const bySkeleton = new Map<string, ImportedJoint[]>();
  for (const { object } of entries) {
    const joint = godotJoint(object);
    if (!joint) continue;
    const joints = bySkeleton.get(joint.skeleton);
    const entry = { object, index: joint.index };
    if (joints) joints.push(entry);
    else bySkeleton.set(joint.skeleton, [entry]);
  }
  return bySkeleton;
});

type Restore = () => void;

function move(object: THREE.Object3D, parent: THREE.Object3D, undo: Restore[]): void {
  const origin = object.parent!;
  const slot = origin.children.indexOf(object);
  parent.add(object);
  undo.push(() => {
    object.removeFromParent();
    origin.children.splice(slot, 0, object);
    object.parent = origin;
  });
}

const identity: ReturnType<typeof localParts> = {
  position: [0, 0, 0],
  quaternion: [0, 0, 0, 1],
  scale: [1, 1, 1],
};

function writeParts(object: THREE.Object3D, parts: ReturnType<typeof localParts>) {
  const update = object.updateMatrix;
  applyNodeTransform(object, parts);
  if (isUnderGodotSkeleton(object)) object.updateMatrix = update;
  object.updateMatrix();
}

/** Godot makes a bone of some glTF nodes that THREE loads as just their mesh, camera or light. */
function jointTarget(object: THREE.Object3D, undo: Restore[]): THREE.Object3D {
  const rest = setBoneContentSeparated(object, true);
  if (!rest) {
    const imported = localParts(object);
    undo.push(() => writeParts(object, imported));
    return object;
  }
  const joint = new THREE.Bone();
  object.parent!.add(joint);
  const skinned = isUnderGodotSkeleton(object);
  writeParts(object, identity);
  undo.push(() => {
    joint.removeFromParent();
    setBoneContentSeparated(object, false);
    writeParts(object, skinned ? identity : rest);
  });
  for (const child of object.children.slice()) {
    if (godotJoint(child) || frameGroupPath(child)) move(child, joint, undo);
  }
  // The skinned mesh stays in skeleton space (gltf_document.cpp:5912-5919).
  if (!skinned) move(object, joint, undo);
  return joint;
}

interface Joint {
  index: number;
  target: THREE.Object3D;
  inSkeletonSpace: boolean;
}

/** Bind once per instance and bone hierarchy. The display walk keeps its original paths. */
export function bindGlbJoints(
  entries: readonly GlbObjectEntry[],
  frame: GlbFrame,
  bones: readonly Bone[],
  poses: BonePoses,
  undo: Restore[]
): Joint[] {
  const joints: Joint[] = [];
  for (const { object, index } of glbJoints(entries).get(frame.path) ?? []) {
    const target = jointTarget(object, undo);
    // An old parent with a collapsed axis has no inverse. Place the changed edge in skeleton space.
    const inSkeletonSpace = poses.parentOf(index) !== bones[index]!.parent;
    if (inSkeletonSpace && target.parent !== frame.host) move(target, frame.host, undo);
    joints.push({ index, target, inSkeletonSpace });
  }
  return joints;
}

export function writeGlbBonePoses(joints: readonly Joint[], poses: BonePoses): void {
  for (const { index, target, inSkeletonSpace } of joints) {
    applyPlacedLocal(target, inSkeletonSpace ? poses.globalPose(index) : poses.localPose(index));
  }
}
