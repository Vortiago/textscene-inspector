/**
 * BackBufferCopy parser: the Node2D properties, and `copy_mode` and `rect` at Godot's defaults
 * (`back_buffer_copy.h:46-47`).
 */

import type { ParsedHeading } from '../../../parser/utils';
import { parseNode2D } from '../../base/node2d/parser';
import { parseOptionalInt } from '../../../parser/valueParsers';
import { BackBufferCopyMode } from '../../../godot/scene/canvasNodes.js';
import { parseBackBufferCopyRect } from './editRect';
import type { BackBufferCopyProperties } from './types';

export function parseBackBufferCopy(
  heading: ParsedHeading,
  properties: Record<string, string>
): BackBufferCopyProperties {
  return {
    ...parseNode2D(heading, properties),
    copy_mode: parseOptionalInt(properties.copy_mode) ?? BackBufferCopyMode.RECT,
    rect: parseBackBufferCopyRect(properties.rect),
  };
}
