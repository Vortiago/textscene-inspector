import { Vector3Axis } from '../../../../godot/math/vector3Axis';
import { BoneAxis } from '../../../../godot/scene/skeletonModifier';
import type { ParsedHeading } from '../../../../parser/utils';
import { fileBoolArgument, fileInt32Argument } from '../../../../godot/variant/variantParser.js';
import { parseSkeletonModifier3D } from '../skeletonmodifier3d/parser';
import {
  newConstraintSetting,
  readConstraintSettings,
  type SettingLeafSetter,
} from '../boneconstraint3d/settings';
import type { AimModifier3DProperties, AimSetting } from './types';

// aim_modifier_3d.h:40-44
function newAimSetting(): AimSetting {
  return {
    ...newConstraintSetting(),
    forwardAxis: BoneAxis.PLUS_Y,
    useEuler: false,
    primaryRotationAxis: Vector3Axis.X,
    useSecondaryRotation: true,
    relative: true,
  };
}

const OWN_LEAVES: Readonly<Record<string, SettingLeafSetter<AimSetting>>> = {
  forward_axis: (setting, value) => {
    setting.forwardAxis = fileInt32Argument(value) ?? setting.forwardAxis;
  },
  use_euler: (setting, value) => {
    setting.useEuler = fileBoolArgument(value);
  },
  primary_rotation_axis: (setting, value) => {
    setting.primaryRotationAxis = fileInt32Argument(value) ?? setting.primaryRotationAxis;
  },
  use_secondary_rotation: (setting, value) => {
    setting.useSecondaryRotation = fileBoolArgument(value);
  },
  relative: (setting, value) => {
    setting.relative = fileBoolArgument(value);
  },
};

export function parseAimModifier3D(
  heading: ParsedHeading,
  properties: Record<string, string>
): AimModifier3DProperties {
  return {
    ...parseSkeletonModifier3D(heading, properties),
    settings: readConstraintSettings(properties, newAimSetting, OWN_LEAVES),
  };
}
