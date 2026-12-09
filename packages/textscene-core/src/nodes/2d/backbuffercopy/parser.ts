import type { ParsedHeading } from '../../../parser/utils';
import { parseNode2D } from '../../base/node2d/parser';
import { parseOptionalInt } from '../../../parser/valueParsers';
import { BackBufferCopyMode } from '../../../godot/scene/canvasNodes.js';
import { enumMember, type EnumValue } from '../../../godot/classdb/enumNames.js';
import { parseBackBufferCopyRect } from './editRect';
import type { BackBufferCopyProperties } from './types';

/** Parses Node2D properties, with `copy_mode` and `rect` at Godot's defaults (`back_buffer_copy.h:46-47`). */
export function parseBackBufferCopy(
  heading: ParsedHeading,
  properties: Record<string, string>
): BackBufferCopyProperties {
  return {
    ...parseNode2D(heading, properties),
    copy_mode: parseCopyMode(properties.copy_mode),
    rect: parseBackBufferCopyRect(properties.rect),
  };
}

/** A mode past the enum copies nothing, as `back_buffer_copy.cpp:33-45` has no case for it. */
function parseCopyMode(value: string | undefined): EnumValue<typeof BackBufferCopyMode> {
  const mode = parseOptionalInt(value);
  if (mode === undefined) return BackBufferCopyMode.RECT;
  return enumMember(BackBufferCopyMode, mode) ?? BackBufferCopyMode.DISABLED;
}
