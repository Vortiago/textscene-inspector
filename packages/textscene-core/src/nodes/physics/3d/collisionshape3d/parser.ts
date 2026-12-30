import type { OverrideLayer, OverridePhase } from '../../../../core/NodeRegistry';
import { headingFile, headingLine } from '../../../../parser/overridePropertyWrites';
import type { ParsedHeading } from '../../../../parser/utils';
import type { CollisionShape3DProperties, DebugLook, DebugLookWrite } from './types';
import { parseNode3D } from '../../../base/node3d/parser';
import { parseColorOrUndefined } from '../../../../utils/colorParser';
import { boolSlotValue } from '../../../../godot/variant/variantBool.js';

function storedLook(properties: Record<string, string>): DebugLook {
  const color = parseColorOrUndefined(properties.debug_color);
  const isFilled = boolSlotValue(properties.debug_fill);
  return { ...(color && { color }), ...(isFilled !== undefined && { isFilled }) };
}

/** The write of a heading, or none where it stores no debug property. */
function lookWrites(stored: Record<string, string>, { file, line }: OverridePhase): DebugLookWrite[] {
  const look = storedLook(stored);
  return Object.keys(look).length > 0 ? [{ look, file, line }] : [];
}

export function parseCollisionShape3D(
  heading: ParsedHeading,
  properties: Record<string, string>,
  override?: OverrideLayer<CollisionShape3DProperties>
): CollisionShape3DProperties {
  const node3d = parseNode3D(heading, properties);
  const result: CollisionShape3DProperties = {
    ...node3d,
    debugLook: storedLook(properties),
    debugLookWrites: override
      ? [...override.held.debugLookWrites, ...lookWrites(override.written, override)]
      : lookWrites(properties, { file: headingFile(properties), line: headingLine(properties) }),
  };
  if (properties.shape) {
    result.shape = properties.shape;
  }
  if (properties.disabled !== undefined) {
    result.disabled = boolSlotValue(properties.disabled) === true;
  }
  return result;
}
