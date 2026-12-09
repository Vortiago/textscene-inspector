/** Parses a ReferenceRect: Control plus a design-time border outline. */

import type { ParsedHeading } from '../../../../parser/utils';
import type { ReferenceRectProperties } from './types';
import { parseControl } from '../control/parser';
import { floatOr, boolOr } from '../../../../parser/valueParsers';
import {
  REFERENCE_RECT_DEFAULT_BORDER_COLOR,
  REFERENCE_RECT_DEFAULT_BORDER_WIDTH,
  REFERENCE_RECT_DEFAULT_EDITOR_ONLY,
} from '../../../../godot/scene/referenceRect';

const CONTEXT = 'ReferenceRect';

export function parseReferenceRect(
  heading: ParsedHeading,
  properties: Record<string, string>
): ReferenceRectProperties {
  const result: ReferenceRectProperties = { ...parseControl(heading, properties) };
  result.borderColor = properties.border_color || REFERENCE_RECT_DEFAULT_BORDER_COLOR;
  // set_border_width (reference_rect.cpp:61-69) stores MAX(0.0, p_width).
  result.borderWidth = Math.max(
    0,
    floatOr(properties.border_width, REFERENCE_RECT_DEFAULT_BORDER_WIDTH, CONTEXT)
  );
  result.editorOnly = boolOr(properties.editor_only, REFERENCE_RECT_DEFAULT_EDITOR_ONLY, CONTEXT);
  return result;
}
