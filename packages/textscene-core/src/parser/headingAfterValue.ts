import { variantEnd } from '../godot/variant/strToVar.js';
import { SECTION_READING } from '../godot/variant/tagReader.js';
import { isIncompleteState, scanValueChunk, type ValueScanState } from '../godot/variant/valueScan.js';
import { godotIndent } from './utils.js';

/** A `[` after a token that can end a value, not a typed `Array[` or `Dictionary[`. */
const MAY_HOLD_HEADING = /[^\s,[(:{]\s*(?<!\b(?:Array|Dictionary))\[/;
const MAY_HOLD_HEADING_ALL = new RegExp(MAY_HOLD_HEADING, 'g');

/** Where a heading opens after a complete value on its line, as Godot reads it, or null. */
export function headingAfterValue(value: string): number | null {
  if (!MAY_HOLD_HEADING.test(value)) return null;
  const end = variantEnd(value, SECTION_READING);
  if (end === null) return null;
  const at = end + godotIndent(value.slice(end));
  return value[at] === '[' ? at : null;
}

/** Whether the scan closes the value at the token before some `[` that may open a heading in `chunk`. */
export function closesBeforeBracket(chunk: string, state: ValueScanState): boolean {
  // One pass, the state carried between matches. A slice never ends on a backslash, which escapes past it.
  let scanState = state;
  let scannedTo = 0;
  for (const match of chunk.matchAll(MAY_HOLD_HEADING_ALL)) {
    if (chunk[match.index] === '\\') continue;
    scanState = scanValueChunk(chunk.slice(scannedTo, match.index + 1), scanState);
    scannedTo = match.index + 1;
    if (!isIncompleteState(scanState)) return true;
  }
  return false;
}

/** Where a heading opens in the last of the lines of a value, as Godot reads it, or null. */
export function headingInLastChunk(lines: readonly string[]): number | null {
  const last = lines[lines.length - 1]!;
  if (!last.includes('[')) return null;
  const joined = lines.join('\n');
  const at = headingAfterValue(joined);
  const lastStart = joined.length - last.length;
  return at !== null && at >= lastStart ? at - lastStart : null;
}
