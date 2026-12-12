import type { Vector3 } from '../../../../godot/math/vector';
import type { SkeletonModifier3DProperties } from '../skeletonmodifier3d/types';

export interface TwoBoneSetting {
  targetNode: string;
  poleNode: string;
  rootBoneName: string;
  rootBone: number;
  middleBoneName: string;
  middleBone: number;
  poleDirection: number;
  poleDirectionVector: Vector3;
  endBoneName: string;
  endBone: number;
  useVirtualEnd: boolean;
  extendEndBone: boolean;
  endBoneDirection: number;
  endBoneLength: number;
}

export interface TwoBoneIK3DProperties extends SkeletonModifier3DProperties {
  mutableBoneAxes: boolean;
  settings: TwoBoneSetting[];
}
