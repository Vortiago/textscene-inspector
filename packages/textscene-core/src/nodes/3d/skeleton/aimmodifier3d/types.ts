import type { BoneConstraint3DProperties, BoneConstraintSetting } from '../boneconstraint3d/types';

export interface AimSetting extends BoneConstraintSetting {
  forwardAxis: number;
  useEuler: boolean;
  primaryRotationAxis: number;
  useSecondaryRotation: boolean;
  relative: boolean;
}

export type AimModifier3DProperties = BoneConstraint3DProperties<AimSetting>;
