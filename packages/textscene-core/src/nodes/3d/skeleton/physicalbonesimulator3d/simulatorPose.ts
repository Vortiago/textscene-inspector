import { perObject } from '@textscene/utils/perObject';
import type { TscnNode } from '../../../../parser/types';
import type { PoseModifierReader } from '../../skeleton3d/poseModifier';
import type { BonePoses } from '../../skeleton3d/skeletonPose';
import type { SkeletonModifier3DProperties } from '../skeletonmodifier3d/types';

/** Written only by the edit of {@link readPhysicalBoneSimulator}. An entry clears with its poses. */
const posesAtSimulator = perObject((_: BonePoses) => new Map<TscnNode, BonePoses>());

/** Its place in the modifier pass, where its bodies read the pose (`physical_bone_simulator_3d.cpp:366`). */
export const readPhysicalBoneSimulator: PoseModifierReader = (node) => {
  if (!(node.properties as SkeletonModifier3DProperties).active) return null;
  return {
    influence: 1,
    // No body simulates here, so the simulator writes no pose back (ADR-0005).
    readsOnly: true,
    edit(poses) {
      posesAtSimulator(poses).set(node, poses.copy());
    },
  };
};

/** The pose the `simulator` node read in its last pass over `poses`, else `poses` itself. */
export function poseAtSimulator(poses: BonePoses, simulator: TscnNode): BonePoses {
  return posesAtSimulator(poses).get(simulator) ?? poses;
}
