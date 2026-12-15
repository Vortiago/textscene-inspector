import type { SkeletonModifier3DProperties } from '../skeletonmodifier3d/types';

export interface VelocityChain {
  index: number;
  rootBoneName: string;
  rootBone: number;
  endBoneName: string;
  endBone: number;
}

export interface LimitAngularVelocityModifier3DProperties extends SkeletonModifier3DProperties {
  max_angular_velocity: number;
  exclude: boolean;
  chain_count: number;
  /** Only chains with authored leaves, in chain index order. */
  chains: VelocityChain[];
}
