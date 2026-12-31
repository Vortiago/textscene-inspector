import { storedReal } from '../../../../godot/math/real';
import { propertyWrites } from '../../../../parser/overridePropertyWrites';
import type { ParsedHeading } from '../../../../parser/utils';
import { boolArgument, floatArgument } from '../shared/modifierSettings';
import { parseSpringBoneCollision3D } from '../springbonecollision3d/parser';
import type { SpringBoneCollisionCapsule3DProperties } from './types';

export function parseSpringBoneCollisionCapsule3D(
  heading: ParsedHeading,
  properties: Record<string, string>
): SpringBoneCollisionCapsule3DProperties {
  return {
    ...parseSpringBoneCollision3D(heading, properties),
    ...capsuleSize(properties),
    inside: boolArgument(properties.inside, false),
  };
}

// spring_bone_collision_capsule_3d.cpp:35-55
function capsuleSize(properties: Record<string, string>): { radius: number; height: number } {
  let radius = storedReal(0.1);
  let height = 0.5;
  for (const [key, value] of propertyWrites(properties)) {
    if (key === 'radius') {
      radius = floatArgument(value, radius, 'SpringBoneCollisionCapsule3D radius');
      if (radius > height * 0.5) height = storedReal(radius * 2);
    } else if (key === 'height') {
      height = floatArgument(value, height, 'SpringBoneCollisionCapsule3D height');
      if (radius > height * 0.5) radius = storedReal(height * 0.5);
    }
  }
  return { radius, height };
}
