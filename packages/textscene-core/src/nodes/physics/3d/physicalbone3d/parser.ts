import { basisFrom, basisGetScale } from '../../../../godot/math/basis';
import { basisFromEulerScale, EulerOrder } from '../../../../godot/math/euler';
import { degToRadf } from '../../../../godot/math/math';
import { basisOfTransform3D, identityTransform3D, transform3DOf } from '../../../../godot/math/transform3d';
import { PhysicalBoneJointType as Joint } from '../../../../godot/scene/physicsBody';
import { readVariant } from '../../../../godot/variant/strToVar';
import { SECTION_READING } from '../../../../godot/variant/tagReader';
import { canConvertStrict, castVariant } from '../../../../godot/variant/variantCast';
import { stringify } from '../../../../godot/variant/variantStringify';
import { VARIANT_TYPE } from '../../../../godot/variant/variantType';
import { componentsOf } from '../../../../godot/variant/variantValue';
import { fileBoolArgument, fileFloatArgument } from '../../../../godot/variant/variantParser';
import { storedReal } from '../../../../godot/math/real';
import { propertyWrites } from '../../../../parser/overridePropertyWrites';
import type { ParsedHeading } from '../../../../parser/utils';
import { parseOptionalInt, realVec3Or } from '../../../../parser/valueParsers';
import { parseNode3D } from '../../../base/node3d/parser';
import type { BoneJoint, PhysicalBone3DProperties } from './types';
import { JOINT_CONSTRAINTS_PREFIX, jointConstraintKey } from '../../../../godot/scene/jointConstraintKey';

// physical_bone_3d.h:86-141, physical_bone_3d.cpp:171-178,253-259,361-367,539-545
function jointData(type: number, values: Map<string, string>): BoneJoint {
  const scalar = (key: string) => {
    const value = fileFloatArgument(values.get(key));
    return value === undefined ? undefined : storedReal(value);
  };
  const angle = (key: string, degrees = 0) => degToRadf(scalar(key) ?? degrees);
  const flag = (key: string) => {
    const raw = values.get(key);
    return raw === undefined ? undefined : fileBoolArgument(raw);
  };
  const axis = (name: string) => ({
    linearEnabled: flag(name + '/linear_limit_enabled') ?? true,
    linearLower: scalar(name + '/linear_limit_lower') ?? 0,
    linearUpper: scalar(name + '/linear_limit_upper') ?? 0,
    angularEnabled: flag(name + '/angular_limit_enabled') ?? true,
    angularLower: angle(name + '/angular_limit_lower'),
    angularUpper: angle(name + '/angular_limit_upper'),
  });
  switch (type) {
    case Joint.PIN:
      return { type };
    case Joint.CONE:
      return { type, swing: angle('swing_span', 45), twist: angle('twist_span', 180) };
    case Joint.HINGE:
      return {
        type,
        enabled: flag('angular_limit_enabled') ?? false,
        lower: angle('angular_limit_lower', -90),
        upper: angle('angular_limit_upper', 90),
      };
    case Joint.SLIDER:
      return {
        type,
        lower: angle('angular_limit_lower'),
        upper: angle('angular_limit_upper'),
        linearLower: scalar('linear_limit_lower') ?? -1,
        linearUpper: scalar('linear_limit_upper') ?? 1,
      };
    case Joint['6DOF']:
      return { type, axes: [axis('x'), axis('y'), axis('z')] };
    default:
      return { type: Joint.NONE };
  }
}

// physical_bone_3d.cpp:709-713
function boneName(raw: string | undefined): string {
  if (raw === undefined) return '';
  const parsed = readVariant(raw, SECTION_READING);
  return 'error' in parsed ? '' : stringify(parsed.value);
}

// variant.cpp:1920-1942
function offsetOf(raw: string | undefined) {
  if (raw === undefined) return undefined;
  const parsed = readVariant(raw, SECTION_READING);
  if ('error' in parsed || !canConvertStrict(parsed.value.type, VARIANT_TYPE.TRANSFORM3D)) return undefined;
  const n = componentsOf(castVariant(parsed.value, VARIANT_TYPE.TRANSFORM3D))!;
  return transform3DOf(
    basisFrom((i) => n[i]!),
    { x: n[9]!, y: n[10]!, z: n[11]! }
  );
}

export function parsePhysicalBone3D(
  heading: ParsedHeading,
  properties: Record<string, string>
): PhysicalBone3DProperties {
  const base = parseNode3D(heading, properties);
  let offset = identityTransform3D();
  let bodyOffset = identityTransform3D();
  let type: number = Joint.NONE;
  const values = new Map<string, string>();
  // physical_bone_3d.cpp:709-724,1088-1117,1139-1143
  for (const [key, value] of propertyWrites(properties)) {
    if (key === 'joint_type') {
      const next = parseOptionalInt(value) ?? Joint.NONE;
      if (type !== next) values.clear();
      type = next;
    } else if (key.startsWith(JOINT_CONSTRAINTS_PREFIX) && type !== Joint.NONE) {
      const { axis, leaf } = jointConstraintKey(key);
      values.set(axis + leaf, value);
    } else if (key === 'body_offset') {
      bodyOffset = offsetOf(value) ?? bodyOffset;
    } else if (key === 'joint_offset') {
      offset = offsetOf(value) ?? offset;
    } else if (key === 'joint_rotation') {
      const { x, y, z } = realVec3Or(value, { x: 0, y: 0, z: 0 }, key);
      const scale = basisGetScale(basisOfTransform3D(offset));
      offset = transform3DOf(basisFromEulerScale([x, y, z], scale, EulerOrder.YXZ), offset.origin);
    }
  }
  return {
    ...base,
    bone_name: boneName(properties.bone_name),
    joint: jointData(type, values),
    joint_offset: offset,
    body_offset: bodyOffset,
  };
}
