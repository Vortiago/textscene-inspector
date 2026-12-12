import * as THREE from 'three';
import { perObject } from '@textscene/utils/perObject';
import type { Bone, BonePoses } from '../../../nodes/3d/skeleton3d/skeletonPose';
import {
  bakedBoneScale,
  frameGroupPath,
  godotJoint,
  godotBoneRest,
  isUnderGodotSkeleton,
  localParts,
} from '../../../resources/formats/glb/godotNodes';
import { placedMeshFrame } from '../../../resources/formats/glb/skinnedMeshSpace';
import { applyNodeTransform, type NodeTransformParts } from '../../nodeTransform';
import { transform3DToMatrix } from '../../nodeTreeTransforms';
import { publishDeclaredPose } from '../../animation/declaredPose';
import { bindJointTracks, type ImportedTransformTarget } from '../../animation/trackTargets';
import { glbPose, resetBoneContent, writeNodeTransform } from './glbNodeTransform';
import { findGlbFrame, type GlbFrame } from './glbPathLookup';
import type { GlbObjectEntry } from './glbHierarchy';

interface Joint {
  index: number;
  target: THREE.Object3D;
  units?: number;
  size?: number;
}
interface ImportedJoint extends Joint {
  reset: () => void;
}

/** Split a glTF joint from its content once, before either animation driver binds or takes a snapshot. */
export const prepareGlbJoints = perObject((entries: readonly GlbObjectEntry[]) => {
  const root = entries[0]?.root;
  const bySkeleton = new Map<string, ImportedJoint[]>();
  const content: THREE.Object3D[] = [];
  const moves: { frame: THREE.Object3D; object: THREE.Object3D }[] = [];
  const animated = root?.animations.length ? new Map<string, ImportedTransformTarget>() : undefined;
  for (const { object } of entries) {
    const frame = placedMeshFrame(object);
    if (frame && object.parent !== frame) moves.push({ frame, object });
    const joint = godotJoint(object);
    if (!joint) {
      // Godot skips transform tracks on a skinned mesh outside the bone table (gltf_document.cpp:5523).
      if (animated && isUnderGodotSkeleton(object)) animated.set(object.name || object.uuid, 'skip');
      continue;
    }
    // The path lookup needs the imported frame hosts before their children move.
    if (!bySkeleton.size) findGlbFrame(entries, joint.skeleton);
    const target = jointTarget(object);
    if (target !== object) {
      resetBoneContent(object);
      content.push(object);
    }
    const parts = localParts(target);
    const imported = glbPose((node) => writeNodeTransform(node, parts));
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
  // A collapsed parent has no inverse. Move the mesh after every joint has its own object.
  for (const { frame, object } of moves) frame.add(object);
  const bind = animated?.size
    ? perObject((clips: THREE.AnimationClip[]) => clips.map((clip) => bindJointTracks(clip, animated)))
    : undefined;
  return { bySkeleton, content, bind };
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

/** Bind the edited hierarchy on each override application. The display walk keeps its original paths. */
export function bindGlbJoints(
  { bySkeleton }: ReturnType<typeof prepareGlbJoints>,
  frame: GlbFrame,
  bones: readonly Bone[],
  poses: BonePoses,
  undo: Restore[]
): Joint[] {
  const joints = bySkeleton.get(frame.path) ?? [];
  for (const joint of joints) undo.push(joint.reset);
  const changed = joints.some(({ index }) => poses.parentOf(index) !== bones[index]!.parent);
  const bound = changed ? reparent(joints, frame.host, poses, undo) : joints;
  const bake = bakedBoneScale(frame.entry.root);
  if (bake === 1) return bound;
  // Only the top joint carries THREE's subtree scale. Other positions use its units (rootScale.ts).
  return bound.map(({ index, target }) => {
    const top = frame.entry.object === frame.entry.root && target.parent === frame.host;
    return top ? { index, target, size: bake } : { index, target, units: bake };
  });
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

function restMatrix(poses: BonePoses, index: number, size: number, units: number) {
  if (poses.usesPose(index)) return;
  const rest = poses.rest(index);
  const matrix = transform3DToMatrix(rest);
  if (size !== 1) matrix.scale(new THREE.Vector3(size, size, size));
  if (units !== 1) matrix.setPosition(rest.origin.x / units, rest.origin.y / units, rest.origin.z / units);
  return matrix;
}

export function writeGlbBonePoses(joints: readonly Joint[], poses: BonePoses): void {
  for (const { index, target, size = 1, units = 1 } of joints) {
    // A matrix decomposition can move a reflection onto an axis the clip does not drive.
    const position = poses.posePosition(index);
    const rotation = poses.poseRotation(index);
    const scale = poses.poseScale(index);
    const parts: NodeTransformParts = {
      position: [position.x / units, position.y / units, position.z / units],
      quaternion: new THREE.Quaternion(rotation.x, rotation.y, rotation.z, rotation.w).normalize().toArray(),
      scale: [scale.x * size, scale.y * size, scale.z * size],
    };
    // Keep sampling the mixer channels while the joint draws its rest matrix (skeleton_3d.cpp:551).
    const rest = restMatrix(poses, index, size, units);
    target.matrixAutoUpdate = !rest;
    publishDeclaredPose(
      target,
      glbPose((object) => {
        applyNodeTransform(object, parts);
        if (!rest) return object.updateMatrix();
        object.matrix.copy(rest);
        object.matrixWorldNeedsUpdate = true;
      })
    );
  }
}
