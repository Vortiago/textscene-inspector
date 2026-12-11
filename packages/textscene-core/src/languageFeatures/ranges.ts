import { parseHeading, type ValueSpan } from '../parser/utils.js';
import type { PropertySlot } from './document.js';
import type { Position, Range } from './types.js';

/**
 * The span of a heading attribute's value, inside its quotes when it has them, and the
 * value itself. The parser's scanner finds both, so a `type=B` inside `name="A type=B"`
 * is text of the name, not an attribute. Godot quotes every string attribute, and a
 * pre-4.0 scene writes an integer `id=1` bare. An unclosed string names nothing yet.
 */
export function headingAttribute(
  line: string,
  key: string
): { readonly span: ValueSpan; readonly value: string } | undefined {
  const heading = parseHeading(line);
  if (!heading || heading.unclosed.has(key)) return undefined;
  const span = heading.valueSpans[key];
  const value = heading.attributes[key];
  if (span === undefined || value === undefined) return undefined;
  return { span, value };
}

/** The range of the key's source text, including any quotes and line breaks. */
export function propertyKeyRange(property: PropertySlot): Range {
  return {
    start: { line: property.startLine - 1, character: property.startColumn },
    end: { line: property.keyEnd.line - 1, character: property.keyEnd.column },
  };
}

export function atOrBefore(position: Position, limit: Position): boolean {
  return (
    position.line < limit.line || (position.line === limit.line && position.character <= limit.character)
  );
}

/** Whether `character` lies on `span`, both ends included, so a cursor just past the end counts. */
export function spanContains(span: ValueSpan, character: number): boolean {
  return character >= span.start && character <= span.end;
}

/** Whether `character` lies on a one-line range, both ends included. */
export function lineRangeContains(range: Range, character: number): boolean {
  return character >= range.start.character && character <= range.end.character;
}

/** A one-line {@link Range} at `line`. */
export function lineRange(line: number, span: ValueSpan): Range {
  return { start: { line, character: span.start }, end: { line, character: span.end } };
}

/** Zero-based lines `fromLine` to `toLine`, each whole. */
export function linesRange(
  document: { readonly lines: readonly string[] },
  fromLine: number,
  toLine: number
): Range {
  return {
    start: { line: fromLine, character: 0 },
    end: { line: toLine, character: document.lines[toLine]?.length ?? 0 },
  };
}
