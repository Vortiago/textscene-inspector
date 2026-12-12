import { Vector3Axis } from '../../../../godot/math/vector3Axis';
import { TransformMode } from '../../../../godot/scene/skeletonModifier';
import type { ParsedHeading } from '../../../../parser/utils';
import { storedReal } from '../../../../godot/math/real.js';
import {
  fileBoolArgument,
  fileFloatArgument,
  fileInt32Argument,
} from '../../../../godot/variant/variantParser.js';
import { parseSkeletonModifier3D } from '../skeletonmodifier3d/parser';
import {
  newConstraintSetting,
  readConstraintSettings,
  type SettingLeafSetter,
} from '../boneconstraint3d/settings';
import type { ConvertTransformModifier3DProperties, ConvertTransformSetting } from './types';

// convert_transform_modifier_3d.h:46-57
function newConvertTransformSetting(): ConvertTransformSetting {
  return {
    ...newConstraintSetting(),
    applyTransformMode: TransformMode.POSITION,
    applyAxis: Vector3Axis.X,
    applyRangeMin: 0,
    applyRangeMax: 0,
    referenceTransformMode: TransformMode.POSITION,
    referenceAxis: Vector3Axis.X,
    referenceRangeMin: 0,
    referenceRangeMax: 0,
    relative: true,
    additive: false,
  };
}

const OWN_LEAVES: Readonly<Record<string, SettingLeafSetter<ConvertTransformSetting>>> = {
  'apply/transform_mode': (setting, value) => {
    setting.applyTransformMode = fileInt32Argument(value) ?? setting.applyTransformMode;
  },
  'apply/axis': (setting, value) => {
    setting.applyAxis = fileInt32Argument(value) ?? setting.applyAxis;
  },
  'apply/range_min': (setting, value) => {
    setting.applyRangeMin = storedReal(fileFloatArgument(value) ?? setting.applyRangeMin);
  },
  'apply/range_max': (setting, value) => {
    setting.applyRangeMax = storedReal(fileFloatArgument(value) ?? setting.applyRangeMax);
  },
  'reference/transform_mode': (setting, value) => {
    setting.referenceTransformMode = fileInt32Argument(value) ?? setting.referenceTransformMode;
  },
  'reference/axis': (setting, value) => {
    setting.referenceAxis = fileInt32Argument(value) ?? setting.referenceAxis;
  },
  'reference/range_min': (setting, value) => {
    setting.referenceRangeMin = storedReal(fileFloatArgument(value) ?? setting.referenceRangeMin);
  },
  'reference/range_max': (setting, value) => {
    setting.referenceRangeMax = storedReal(fileFloatArgument(value) ?? setting.referenceRangeMax);
  },
  relative: (setting, value) => {
    setting.relative = fileBoolArgument(value);
  },
  additive: (setting, value) => {
    setting.additive = fileBoolArgument(value);
  },
};

export function parseConvertTransformModifier3D(
  heading: ParsedHeading,
  properties: Record<string, string>
): ConvertTransformModifier3DProperties {
  return {
    ...parseSkeletonModifier3D(heading, properties),
    settings: readConstraintSettings(properties, newConvertTransformSetting, OWN_LEAVES),
  };
}
