import { VECTOR3_ZERO } from '../../../../godot/math/vector';
import { BoneDirection, SecondaryDirection } from '../../../../godot/scene/skeletonModifier';
import {
  fileBoolArgument,
  fileFloatArgument,
  fileInt32Argument,
} from '../../../../godot/variant/variantParser';
import type { ParsedHeading } from '../../../../parser/utils';
import { castVariant } from '../../../../godot/variant/variantCast';
import { VARIANT_TYPE } from '../../../../godot/variant/variantType';
import { readVariant } from '../../../../godot/variant/strToVar';
import { SECTION_READING } from '../../../../godot/variant/tagReader';
import { boolOr } from '../../../../parser/valueParsers';
import { parseSkeletonModifier3D } from '../skeletonmodifier3d/parser';
import {
  readModifierSettings,
  nodePathLeaf,
  stringLeaf,
  type SettingLeafSetter,
} from '../shared/modifierSettings';
import type { TwoBoneSetting, TwoBoneIK3DProperties } from './types';

// two_bone_ik_3d.h:39-65
function newSetting(): TwoBoneSetting {
  return {
    targetNode: '',
    poleNode: '',
    rootBoneName: '',
    rootBone: -1,
    middleBoneName: '',
    middleBone: -1,
    poleDirection: SecondaryDirection.NONE,
    poleDirectionVector: VECTOR3_ZERO,
    endBoneName: '',
    endBone: -1,
    useVirtualEnd: false,
    extendEndBone: false,
    endBoneDirection: BoneDirection.FROM_PARENT,
    endBoneLength: 0,
  };
}

// two_bone_ik_3d.cpp:33-79
const LEAVES: Readonly<Record<string, SettingLeafSetter<TwoBoneSetting>>> = {
  target_node: (setting, value) => {
    setting.targetNode = nodePathLeaf(value, setting.targetNode);
  },
  pole_node: (setting, value) => {
    setting.poleNode = nodePathLeaf(value, setting.poleNode);
  },
  root_bone_name: (setting, value) => {
    setting.rootBoneName = stringLeaf(value);
  },
  root_bone: (setting, value) => {
    setting.rootBone = fileInt32Argument(value) ?? setting.rootBone;
  },
  middle_bone_name: (setting, value) => {
    setting.middleBoneName = stringLeaf(value);
  },
  middle_bone: (setting, value) => {
    setting.middleBone = fileInt32Argument(value) ?? setting.middleBone;
  },
  pole_direction: (setting, value) => {
    setting.poleDirection = fileInt32Argument(value) ?? setting.poleDirection;
  },
  pole_direction_vector: (setting, value) => {
    // two_bone_ik_3d.cpp:444-450
    if (setting.poleDirection !== SecondaryDirection.CUSTOM) return;
    const parsed = readVariant(value, SECTION_READING);
    if ('error' in parsed) return;
    const vector = castVariant(parsed.value, VARIANT_TYPE.VECTOR3);
    if (vector.type !== VARIANT_TYPE.VECTOR3) return;
    const [x, y, z] = vector.value;
    setting.poleDirectionVector = { x: x!, y: y!, z: z! };
  },
  end_bone_name: (setting, value) => {
    setting.endBoneName = stringLeaf(value);
  },
  end_bone: (setting, value) => {
    setting.endBone = fileInt32Argument(value) ?? setting.endBone;
  },
  use_virtual_end: (setting, value) => {
    // two_bone_ik_3d.cpp:325-332
    setting.useVirtualEnd = fileBoolArgument(value);
    if (setting.useVirtualEnd) setting.extendEndBone = true;
  },
  extend_end_bone: (setting, value) => {
    setting.extendEndBone = fileBoolArgument(value);
  },
  'end_bone/direction': (setting, value) => {
    setting.endBoneDirection = fileInt32Argument(value) ?? setting.endBoneDirection;
  },
  'end_bone/length': (setting, value) => {
    setting.endBoneLength = fileFloatArgument(value, 'firstVariantFloat32') ?? setting.endBoneLength;
  },
};

export function parseTwoBoneIK3D(
  heading: ParsedHeading,
  properties: Record<string, string>
): TwoBoneIK3DProperties {
  return {
    ...parseSkeletonModifier3D(heading, properties),
    // ik_modifier_3d.h:43
    mutableBoneAxes: boolOr(properties.mutable_bone_axes, true, 'TwoBoneIK3D mutable_bone_axes'),
    settings: readModifierSettings('TwoBoneIK3D', properties, newSetting, LEAVES),
  };
}
