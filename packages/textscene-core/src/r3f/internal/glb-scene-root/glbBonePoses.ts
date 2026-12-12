import * as THREE from 'three';
import { perObject } from '@textscene/utils/perObject';
import type { Bone, BonePoses } from '../../../nodes/3d/skeleton3d/skeletonPose';
import {
  frameGroupPath,
  godotJoint,
  godotBoneRest,
  isUnderGodotSkeleton,
  localParts,
} from '../../../resources/formats/glb/godotNodes';
import { placedMeshFrame } from '../../../resources/formats/glb/skinnedMeshSpace';
import { applyNodeTransform, type NodeTransformParts } from '../../nodeTransform';
import { setMatrixFromTransform3D } from '../../nodeTreeTransforms';
import { publishDeclaredPose } from '../../animation/declaredPose';
import { bindJointTracks } from '../../animation/trackTargets';
import { resetBoneContent, writeNodeTransform } from './glbNodeTransform';
import { findGlbFrame, type GlbFrame } from './glbPathLookup';
import type { GlbObjectEntry } from './glbHierarchy';

interface Joint {
  index: number;
  target: THREE.Object3D;
}
interface ImportedJoint extends Joint {
  reset: () => void;
}

/** Split a glTF joint from its content once, before either animation driver binds or takes a snapshot. */
export const prepareGlbJoints = perObject((entries: readonly GlbObjectEntry[]) => {
  const root = entries[0]?.root;
  const bySkeleton = new Map<string, ImportedJoint[]>();
  const meshes = new Map<THREE.Object3D, THREE.Object3D[]>();
  const content: THREE.Object3D[] = [];
  const animated = root?.animations.length ? new Map<string, THREE.Object3D>() : undefined;
  for (const { object } of entries) {
    const frame = placedMeshFrame(object);
    if (frame) {
      const held = meshes.get(frame);
      if (held) held.push(object);
      else meshes.set(frame, [object]);
    }
    const joint = godotJoint(object);
    if (!joint) continue;
    // The path lookup needs the imported frame hosts before their children move.
    if (!bySkeleton.size) findGlbFrame(entries, joint.skeleton);
    const target = jointTarget(object);
    if (target !== object) {
      resetBoneContent(object);
      content.push(object);
    }
    const parts = localParts(target);
    const imported = (node: THREE.Object3D) => writeNodeTransform(node, parts);
    const autoUpdate = target.matrixAutoUpdate;
    const reset = () => {
      target.matrixAutoUpdate = autoUpdate;
      publishDeclaredPose(target, imported);
    };
    if (animated) {
      animated.set(object.name || object.uuid, target);
      reset();
    }
    const joints = bySkeleton.get(joint.skeleton);
    const entry = { target, index: joint.index, reset };
    if (joints) joints.push(entry);
    else bySkeleton.set(joint.skeleton, [entry]);
  }
  const bind = animated?.size
    ? perObject((clips: THREE.AnimationClip[]) => clips.map((clip) => bindJointTracks(clip, animated)))
    : undefined;
  return { bySkeleton, meshes, content, bind };
});

/** Bind a clip copy so its tracks target bones in this instance. */
export function bindGlbClips(
  entries: readonly GlbObjectEntry[],
  clips: THREE.AnimationClip[]
): THREE.AnimationClip[] {
  return prepareGlbJoints(entries).bind?.(clips) ?? clips;
}

type Restore = () => void;

function move(object: THREE.Object3D, parent: THREE.Object3D, undo: Restore[]): void {
  const origin = object.parent!;
  if (origin === parent) return;
  const slot = origin.children.indexOf(object);
  parent.add(object);
  undo.push(() => {
    object.removeFromParent();
    origin.children.splice(slot, 0, object);
    object.parent = origin;
  });
}

/** Godot makes a bone of some glTF nodes that THREE loads as just their mesh, camera or light. */
function jointTarget(object: THREE.Object3D): THREE.Object3D {
  const rest = godotBoneRest(object);
  if (!rest) return object;
  const joint = new THREE.Bone();
  applyNodeTransform(joint, rest);
  const parent = object.parent!;
  const index = parent.children.indexOf(object);
  parent.children.splice(index, 0, joint);
  joint.parent = parent;
  for (const child of object.children.slice()) {
    if (godotJoint(child) || frameGroupPath(child)) joint.add(child);
  }
  // The skinned mesh stays in skeleton space (gltf_document.cpp:5912-5919).
  if (!isUnderGodotSkeleton(object)) joint.add(object);
  return joint;
}

/** Bind once per instance and bone hierarchy. The display walk keeps its original paths. */
export function bindGlbJoints(
  { bySkeleton, meshes }: ReturnType<typeof prepareGlbJoints>,
  frame: GlbFrame,
  bones: readonly Bone[],
  poses: BonePoses,
  undo: Restore[]
): Joint[] {
  const joints = bySkeleton.get(frame.path) ?? [];
  for (const joint of joints) undo.push(joint.reset);
  // A skinned mesh under a collapsed joint cannot cancel the joint with its inverse.
  for (const mesh of meshes.get(frame.host) ?? []) move(mesh, frame.host, undo);
  if (!joints.some(({ index }) => poses.parentOf(index) !== bones[index]!.parent)) return joints;
  return reparent(joints, frame.host, poses, undo);
}

/** Move parents first to avoid cycles. Each track stays local to the edited parent. */
function reparent(
  joints: readonly Joint[],
  frame: THREE.Object3D,
  poses: BonePoses,
  undo: Restore[]
): Joint[] {
  const targets = new Map(joints.map(({ index, target }) => [index, target]));
  const result: Joint[] = [];
  for (const index of poses.rig.order) {
    const parent = targets.get(poses.parentOf(index)) ?? frame;
    let target = targets.get(index);
    if (target) move(target, parent, undo);
    else {
      const added = new THREE.Bone();
      parent.add(added);
      undo.push(() => added.removeFromParent());
      target = added;
      targets.set(index, target);
    }
    result.push({ index, target });
  }
  return result;
}

export function writeGlbBonePoses(joints: readonly Joint[], poses: BonePoses): void {
  for (const { index, target } of joints) {
    // A matrix decomposition can move a reflection onto an axis the clip does not drive.
    const position = poses.posePosition(index);
    const rotation = poses.poseRotation(index);
    const scale = poses.poseScale(index);
    const parts: NodeTransformParts = {
      position: [position.x, position.y, position.z],
      quaternion: new THREE.Quaternion(rotation.x, rotation.y, rotation.z, rotation.w).normalize().toArray(),
      scale: [scale.x, scale.y, scale.z],
    };
    // Keep sampling the mixer channels while the joint draws its rest matrix (skeleton_3d.cpp:551).
    const rest = poses.usesPose(index) ? undefined : poses.rest(index);
    target.matrixAutoUpdate = !rest;
    publishDeclaredPose(target, (object) => {
      if (!rest) return writeNodeTransform(object, parts);
      applyNodeTransform(object, parts);
      setMatrixFromTransform3D(object.matrix, rest);
      object.matrixWorldNeedsUpdate = true;
    });
  }
}
