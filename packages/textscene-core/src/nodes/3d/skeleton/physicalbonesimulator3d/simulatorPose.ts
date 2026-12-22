import { perObject } from '@textscene/utils/perObject';
import { identityTransform3D, type Transform3D } from '../../../../godot/math/transform3d';
import type { TscnNode } from '../../../../parser/types';
import type { PoseModifierReader } from '../../skeleton3d/poseModifier';
import type { BonePoses } from '../../skeleton3d/skeletonPose';
import type { SkeletonModifier3DProperties } from '../skeletonmodifier3d/types';

/** Written only by the edit of {@link readPhysicalBoneSimulator}. An entry clears with its poses. */
const globalPosesAtSimulator = perObject((_: BonePoses) => new Map<TscnNode, readonly Transform3D[]>());

/** Its place in the modifier pass, where its bodies read the pose (`physical_bone_simulator_3d.cpp:366`). */
export const readPhysicalBoneSimulator: PoseModifierReader = (node) => {
  if (!(node.properties as SkeletonModifier3DProperties).active) return null;
  return {
    influence: 1,
    // No body simulates here, so the simulator writes no pose back (ADR-0005).
    readsOnly: true,
    edit(poses) {
      // Every bone, as `_pose_updated` copies each global pose (`physical_bone_simulator_3d.cpp:71-90`).
      globalPosesAtSimulator(poses).set(node, poses.globalPoses());
    },
  };
};

readPhysicalBoneSimulator.readsOnly = true;

/** The global pose of `bone` at `simulator` in its last pass over `poses`, else the one `poses` holds. */
export function globalPoseAtSimulator(poses: BonePoses, simulator: TscnNode, bone: number): Transform3D {
  const atSimulator = globalPosesAtSimulator(poses).get(simulator);
  return atSimulator ? (atSimulator[bone] ?? identityTransform3D()) : poses.globalPose(bone);
}
