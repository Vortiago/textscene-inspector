import { perObject } from '../../../utils/perObject.js';

/** The fields of a version 3 source map that name a generated position. */
export interface SourceMap {
  sources: readonly string[];
  names: readonly string[];
  mappings: string;
}

export interface OriginalPosition {
  source: string;
  line: number;
  name: string | null;
}

/** The source of the last mapping at or before `column` of `line`, null for none or an unmapped segment. */
export function originalPositionOf(map: SourceMap, line: number, column: number): OriginalPosition | null {
  const segments = mappingLinesOf(map).segmentsOf(line);
  let low = 0;
  let high = segments.length / SEGMENT_FIELDS;
  while (low < high) {
    const middle = (low + high) >> 1;
    if (segments[middle * SEGMENT_FIELDS]! <= column) low = middle + 1;
    else high = middle;
  }
  if (low === 0) return null;
  const at = (low - 1) * SEGMENT_FIELDS;
  const source = segments[at + 1]!;
  if (source < 0) return null;
  const name = segments[at + 3]!;
  return {
    source: map.sources[source] ?? '',
    line: segments[at + 2]!,
    name: name < 0 ? null : (map.names[name] ?? null),
  };
}

/** A decoded segment's generated column, source, source line and name, -1 for a source or name it lacks. */
const SEGMENT_FIELDS = 4;

const mappingLinesOf = perObject((map: SourceMap) => new MappingLines(map.mappings));

/** A map's mappings, decoded only on the lines a lookup names: a phone's bundle has millions of mappings. */
class MappingLines {
  /** Each scanned line's start in `mappings`, and the source, line, column and name it carries in. */
  private readonly starts: number[] = [0];
  private readonly carried: number[][] = [[0, 0, 0, 0]];
  private readonly decoded = new Map<number, Int32Array>();

  constructor(private readonly mappings: string) {}

  segmentsOf(line: number): Int32Array {
    let segments = this.decoded.get(line);
    if (!segments) this.decoded.set(line, (segments = this.decode(line)));
    return segments;
  }

  private decode(line: number): Int32Array {
    while (this.starts.length <= line && this.starts.at(-1)! <= this.mappings.length) this.scanNextLine();
    if (this.starts.length <= line || this.starts[line]! > this.mappings.length) return new Int32Array(0);
    const state = [...this.carried[line]!];
    const fields: number[] = [];
    walkLine(this.mappings, this.starts[line]!, state, (column, hasSource, hasName) =>
      fields.push(column, hasSource ? state[0]! : -1, state[1]!, hasName ? state[3]! : -1)
    );
    return Int32Array.from(fields);
  }

  private scanNextLine(): void {
    const last = this.starts.length - 1;
    const state = [...this.carried[last]!];
    this.starts.push(walkLine(this.mappings, this.starts[last]!, state, () => {}) + 1);
    this.carried.push(state);
  }
}

const BASE64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
const DIGITS = new Int8Array(128);
for (let index = 0; index < BASE64.length; index++) DIGITS[BASE64.charCodeAt(index)] = index;
const VLQ_CONTINUES = 32;
const COMMA = 44;
const SEMICOLON = 59;

/**
 * Adds each segment of the line starting at `start` to `state`, calls `onSegment` after each, and
 * answers where the line ends. Every field but the generated column carries on into the next line.
 */
function walkLine(
  mappings: string,
  start: number,
  state: number[],
  onSegment: (column: number, hasSource: boolean, hasName: boolean) => void
): number {
  let at = start;
  let column = 0;
  while (at < mappings.length && mappings.charCodeAt(at) !== SEMICOLON) {
    let fields = 0;
    while (at < mappings.length) {
      const code = mappings.charCodeAt(at);
      if (code === COMMA || code === SEMICOLON) break;
      let value = 0;
      let shift = 0;
      let digit: number;
      do {
        digit = DIGITS[mappings.charCodeAt(at++)]!;
        value += (digit & (VLQ_CONTINUES - 1)) << shift;
        shift += 5;
      } while (digit & VLQ_CONTINUES);
      // The lowest bit is the sign.
      const signed = value & 1 ? -(value >>> 1) : value >>> 1;
      if (fields === 0) column += signed;
      else state[fields - 1] = state[fields - 1]! + signed;
      fields += 1;
    }
    if (fields > 0) onSegment(column, fields >= 4, fields >= 5);
    if (mappings.charCodeAt(at) === COMMA) at += 1;
  }
  return at;
}
