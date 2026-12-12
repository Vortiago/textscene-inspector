import type { BoneConstraint3DProperties, BoneConstraintSetting } from '../boneconstraint3d/types';

export interface ConvertTransformSetting extends BoneConstraintSetting {
  applyTransformMode: number;
  applyAxis: number;
  applyRangeMin: number;
  applyRangeMax: number;
  referenceTransformMode: number;
  referenceAxis: number;
  referenceRangeMin: number;
  referenceRangeMax: number;
  relative: boolean;
  additive: boolean;
}

export type ConvertTransformModifier3DProperties = BoneConstraint3DProperties<ConvertTransformSetting>;
