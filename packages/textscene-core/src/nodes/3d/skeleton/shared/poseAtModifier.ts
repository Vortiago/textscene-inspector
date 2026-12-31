import { perObject } from '@textscene/utils/perObject';
import { identityTransform3D, type Transform3D } from '../../../../godot/math/transform3d';
import type { TscnNode } from '../../../../parser/types';
import type { PoseModifierReader } from '../../skeleton3d/poseModifier';
import type { BonePoses } from '../../skeleton3d/skeletonPose';
import type { SkeletonModifier3DProperties } from '../skeletonmodifier3d/types';

/** Written only by the edit of {@link readPoseAtModifier}. An entry clears with its poses. */
const globalPosesAtModifier = perObject((_: BonePoses) => new Map<TscnNode, readonly Transform3D[]>());

/** @canonical The reader of a modifier that writes no pose and hands on the one at its place in the pass */
export const readPoseAtModifier: PoseModifierReader = (node) => {
  if (!(node.properties as SkeletonModifier3DProperties).active) return null;
  return {
    // It writes no pose, so no influence blends one.
    influence: 1,
    readsOnly: true,
    // physical_bone_simulator_3d.cpp:71-90, spring_bone_simulator_3d.cpp:1502-1514
    edit(poses) {
      globalPosesAtModifier(poses).set(node, poses.globalPoses());
    },
  };
};

readPoseAtModifier.readsOnly = true;

/** @canonical The global pose of `bone` at `modifier` in its last pass over `poses`, else the one `poses` holds. */
export function globalPoseAtModifier(poses: BonePoses, modifier: TscnNode, bone: number): Transform3D {
  const atModifier = globalPosesAtModifier(poses).get(modifier);
  return atModifier ? (atModifier[bone] ?? identityTransform3D()) : poses.globalPose(bone);
}
