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
  target_node: (s, v) => {
    s.targetNode = nodePathLeaf(v, s.targetNode);
  },
  pole_node: (s, v) => {
    s.poleNode = nodePathLeaf(v, s.poleNode);
  },
  root_bone_name: (s, v) => {
    s.rootBoneName = stringLeaf(v);
  },
  root_bone: (s, v) => {
    s.rootBone = fileInt32Argument(v) ?? s.rootBone;
  },
  middle_bone_name: (s, v) => {
    s.middleBoneName = stringLeaf(v);
  },
  middle_bone: (s, v) => {
    s.middleBone = fileInt32Argument(v) ?? s.middleBone;
  },
  pole_direction: (s, v) => {
    s.poleDirection = fileInt32Argument(v) ?? s.poleDirection;
  },
  pole_direction_vector: (s, v) => {
    // two_bone_ik_3d.cpp:444-450
    if (s.poleDirection !== SecondaryDirection.CUSTOM) return;
    const parsed = readVariant(v, SECTION_READING);
    if ('error' in parsed) return;
    const vector = castVariant(parsed.value, VARIANT_TYPE.VECTOR3);
    if (vector.type !== VARIANT_TYPE.VECTOR3) return;
    const [x, y, z] = vector.value;
    s.poleDirectionVector = { x: x!, y: y!, z: z! };
  },
  end_bone_name: (s, v) => {
    s.endBoneName = stringLeaf(v);
  },
  end_bone: (s, v) => {
    s.endBone = fileInt32Argument(v) ?? s.endBone;
  },
  use_virtual_end: (s, v) => {
    // two_bone_ik_3d.cpp:325-332
    s.useVirtualEnd = fileBoolArgument(v);
    if (s.useVirtualEnd) s.extendEndBone = true;
  },
  extend_end_bone: (s, v) => {
    s.extendEndBone = fileBoolArgument(v);
  },
  'end_bone/direction': (s, v) => {
    s.endBoneDirection = fileInt32Argument(v) ?? s.endBoneDirection;
  },
  'end_bone/length': (s, v) => {
    s.endBoneLength = fileFloatArgument(v, 'firstVariantFloat32') ?? s.endBoneLength;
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
