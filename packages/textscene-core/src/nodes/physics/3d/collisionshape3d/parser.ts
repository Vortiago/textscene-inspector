import type { ParsedHeading } from '../../../../parser/utils';
import type { CollisionShape3DProperties } from './types';
import { parseNode3D } from '../../../base/node3d/parser';
import { parseColorOrUndefined } from '../../../../utils/colorParser';
import { boolSlotValue } from '../../../../godot/variant/variantBool.js';

export function parseCollisionShape3D(
  heading: ParsedHeading,
  properties: Record<string, string>
): CollisionShape3DProperties {
  const node3d = parseNode3D(heading, properties);
  const result: CollisionShape3DProperties = {
    ...node3d,
    debugColor: parseColorOrUndefined(properties.debug_color),
    debugFill: boolSlotValue(properties.debug_fill),
  };
  if (properties.shape) {
    result.shape = properties.shape;
  }
  if (properties.disabled !== undefined) {
    result.disabled = boolSlotValue(properties.disabled) === true;
  }
  return result;
}
