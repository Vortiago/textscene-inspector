import type { Object3D } from 'three';
import { perObject } from '@textscene/utils/perObject';
import { relativeTransform3D } from '../../../godot/math/transform3d';
import type { Bone, BonePoses } from '../../../nodes/3d/skeleton3d/skeletonPose';
import { godotJoint, setBoneContentBase } from '../../../resources/formats/glb/godotNodes';
import { applyPlacedParts, placedLocalParts } from '../../nodeTransform';
import type { GlbObjectEntry } from './glbHierarchy';

export const glbJoints = perObject((entries: readonly GlbObjectEntry[]) => {
  const bySkeleton = new Map<string, Object3D[]>();
  for (const { object } of entries) {
    const joint = godotJoint(object);
    if (!joint) continue;
    const joints = bySkeleton.get(joint.skeleton);
    if (joints) joints.push(object);
    else bySkeleton.set(joint.skeleton, [object]);
  }
  return bySkeleton;
});

function jointLocal(poses: BonePoses, index: number, parent: number) {
  if (poses.parentOf(index) === parent) return poses.localPose(index);
  // Keep the clone's hierarchy stable when the file changes a bone's parent.
  const global = poses.globalPose(index);
  return parent < 0 ? global : relativeTransform3D(global, poses.globalPose(parent));
}

export function writeGlbBonePoses(
  joints: readonly Object3D[],
  bones: readonly Bone[],
  poses: BonePoses
): void {
  for (const object of joints) {
    const { index } = godotJoint(object)!;
    const local = jointLocal(poses, index, bones[index]!.parent);
    applyPlacedParts(object, placedLocalParts(local));
    object.updateMatrix();
    setBoneContentBase(object, object.matrix);
  }
}
