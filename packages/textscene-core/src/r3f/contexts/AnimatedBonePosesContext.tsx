/**
 * The poses an AnimationPlayer writes to a Skeleton3D, by the live path of the skeleton (ADR-0016,
 * ADR-0017). The meshes bound to the skeleton listen and update their skin in place.
 */

import type { BoneSample, BoneTransport } from '../../nodes/3d/skeleton3d/poseSample';
import { createPushStoreContext, type PushStore } from './pushStore';

export type AnimatedBonePoseRegistry = PushStore<BoneSample>;

const { Provider: AnimatedBonePosesProvider, useStore: useBoneTransport } =
  createPushStoreContext<BoneTransport>('AnimatedBonePosesContext');

/** Skeletons and retargeted riders receive bone samples at their live paths. Relay keys have a prefix. */
export const useAnimatedBonePoses = (): AnimatedBonePoseRegistry =>
  useBoneTransport() as AnimatedBonePoseRegistry;

export { AnimatedBonePosesProvider, useBoneTransport };
