/**
 * CodeEdit parser: TextEdit's parse plus the gutter, folding, indent, guideline and
 * delimiter members this slice draws (`types.ts` documents each).
 */

import { type ParsedHeading } from '../../../../parser/utils';
import { parseOptionalBool, parseOptionalInt } from '../../../../parser/valueParsers';
import { slotInt } from '../../../../godot/variant/intSlots.js';
import { packedArrayBody } from '../../../../godot/variant/variantParser.js';
import { parsePackedStringArray } from '../../../../parser/utils.js';
import { INT_ARRAY_FORMS } from './arrayForms.js';
import { parseTextEdit } from '../textedit/parser';
import type { CodeEditProperties } from './types';

function parseIntArray(value: string | undefined): number[] | undefined {
  if (value === undefined) return undefined;
  const body = packedArrayBody(INT_ARRAY_FORMS, value)?.body;
  if (body === undefined) return undefined;
  return body
    .split(',')
    .map((element) => element.trim())
    .filter((element) => element.length > 0)
    .map((element) => slotInt(element) ?? 0);
}

/** An unreadable value reads as absent, the class default. */
function parseStringArray(value: string | undefined): string[] | undefined {
  if (value === undefined) return undefined;
  return parsePackedStringArray(value) ?? undefined;
}

export function parseCodeEdit(
  heading: ParsedHeading,
  properties: Record<string, string>
): CodeEditProperties {
  return {
    ...parseTextEdit(heading, properties),
    gutterDrawLineNumbers: parseOptionalBool(properties.gutters_draw_line_numbers),
    gutterZeroPadLineNumbers: parseOptionalBool(properties.gutters_zero_pad_line_numbers),
    gutterLineNumbersMinDigits: parseOptionalInt(properties.gutters_line_numbers_min_digits),
    gutterDrawBookmarks: parseOptionalBool(properties.gutters_draw_bookmarks),
    gutterDrawBreakpoints: parseOptionalBool(properties.gutters_draw_breakpoints_gutter),
    gutterDrawExecutingLines: parseOptionalBool(properties.gutters_draw_executing_lines),
    gutterDrawFoldGutter: parseOptionalBool(properties.gutters_draw_fold_gutter),
    lineFolding: parseOptionalBool(properties.line_folding),
    indentSize: parseOptionalInt(properties.indent_size),
    lineLengthGuidelines: parseIntArray(properties['line_length_guidelines']),
    delimiterComments: parseStringArray(properties['delimiter_comments']),
    delimiterStrings: parseStringArray(properties['delimiter_strings']),
  };
}
