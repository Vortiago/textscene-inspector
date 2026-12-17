import {
  readModifierSettings,
  stringLeaf,
  nodePathLeaf,
  type SettingLeafSetter,
} from '../shared/modifierSettings.js';
export type { SettingLeafSetter } from '../shared/modifierSettings.js';
import { ReferenceType } from '../../../../godot/scene/boneConstraint3d.js';
import { storedReal } from '../../../../godot/math/real.js';
import { fileFloatArgument, fileInt32Argument } from '../../../../godot/variant/variantParser.js';
import type { BoneConstraintSetting } from './types.js';
import { BONE_CONSTRAINT_3D_SETTINGS } from '../../../../godot/classdb/skeletonModifierFamilies.js';
/** A setting as `memnew(BoneConstraint3DSetting)` makes it (`bone_constraint_3d.h:44-57`). */
export function newConstraintSetting(): BoneConstraintSetting {
  return {
    amount: 1,
    applyBoneName: '',
    applyBone: -1,
    referenceType: ReferenceType.BONE,
    referenceBoneName: '',
    referenceBone: -1,
    referenceNode: '',
  };
}

/** The leaves `BoneConstraint3D::_set` has an arm for (`bone_constraint_3d.cpp:39-54`). */
const BASE_LEAF_SETTERS: Readonly<Record<string, SettingLeafSetter<BoneConstraintSetting>>> = {
  amount: (setting, value) => {
    setting.amount = storedReal(fileFloatArgument(value) ?? setting.amount);
  },
  apply_bone_name: (setting, value) => {
    setting.applyBoneName = stringLeaf(value);
  },
  apply_bone: (setting, value) => {
    setting.applyBone = fileInt32Argument(value) ?? setting.applyBone;
  },
  reference_type: (setting, value) => {
    setting.referenceType = fileInt32Argument(value) ?? setting.referenceType;
  },
  reference_bone_name: (setting, value) => {
    setting.referenceBoneName = stringLeaf(value);
  },
  reference_bone: (setting, value) => {
    setting.referenceBone = fileInt32Argument(value) ?? setting.referenceBone;
  },
  reference_node: (setting, value) => {
    setting.referenceNode = nodePathLeaf(value, setting.referenceNode);
  },
};

/**
 * The settings a node's `setting_count` and `settings/*` keys build. `create` makes a new setting,
 * and `ownLeaves` adds the leaves of the subclass to the seven the base reads.
 */
export function readConstraintSettings<Setting extends BoneConstraintSetting>(
  properties: Record<string, string>,
  create: () => Setting,
  ownLeaves: Readonly<Record<string, SettingLeafSetter<Setting>>>
): Setting[] {
  return readModifierSettings<Setting>(BONE_CONSTRAINT_3D_SETTINGS, properties, create, {
    ...BASE_LEAF_SETTERS,
    ...ownLeaves,
  });
}
