import { QUATERNION_IDENTITY } from '../../../../godot/math/quaternion';
import { VECTOR3_ZERO } from '../../../../godot/math/vector';
import type { ParsedHeading } from '../../../../parser/utils';
import { intOr } from '../../../../parser/valueParsers';
import { parseNode3D } from '../../../base/node3d/parser';
import { quaternionLeaf, stringLeaf, vector3Leaf } from '../shared/modifierSettings';
import type { SpringBoneCollision3DProperties } from './types';

/** @canonical Parse what each SpringBoneCollision3D shape shares: its bone and its offsets */
export function parseSpringBoneCollision3D(
  heading: ParsedHeading,
  properties: Record<string, string>
): SpringBoneCollision3DProperties {
  const { bone_name: boneName } = properties;
  return {
    ...parseNode3D(heading, properties),
    boneName: boneName === undefined ? '' : stringLeaf(boneName),
    bone: intOr(properties.bone, -1, 'SpringBoneCollision3D bone'),
    positionOffset: vector3Leaf(properties.position_offset, VECTOR3_ZERO),
    rotationOffset: quaternionLeaf(properties.rotation_offset, QUATERNION_IDENTITY),
  };
}
