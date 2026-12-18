import { blockLayout, type Layout } from '../template/blockLayout.js';
import { structLookup } from '../template/compute/elementPasses.js';
import { glslShapeOf } from '../template/glslTypes.js';
import type { TemplateStageNode } from '../template/templateTree.js';

/** A scalar, the lanes of a vector or a matrix, or one `MemberValues` for each struct in an array. */
export type MemberValue = number | boolean | readonly number[] | readonly MemberValues[];

/** The members of Godot's struct by name. */
export interface MemberValues {
  readonly [member: string]: MemberValue;
}

/** A host lays out Godot's struct as the shader reads it. */
export function structLayout(stage: TemplateStageNode, name: string): Layout {
  const structOf = structLookup(stage);
  const struct = structOf(name);
  if (!struct) throw new Error(`expected the struct ${name} in the template stage, found none`);
  return blockLayout(struct.members, 'std430', structOf);
}

/** Writes `values` into `into` when given, else into new words, with zero for each member they leave out. */
export type StructWords = (values: MemberValues, into?: Uint32Array) => Uint32Array;

/** The words of Godot's struct `name` as the template lays it out. */
export function structWords(stage: TemplateStageNode, name: string): StructWords {
  const structOf = structLookup(stage);
  const layout = structLayout(stage, name);
  const layouts = new Map<string, Layout | undefined>();
  const nestedLayout = (type: string): Layout | undefined => {
    if (!layouts.has(type)) {
      const struct = structOf(type);
      layouts.set(type, struct && blockLayout(struct.members, 'std430', structOf));
    }
    return layouts.get(type);
  };
  return (values, into) => {
    const words = into?.fill(0) ?? new Uint32Array(layout.size / 4);
    writeStruct(words, nestedLayout, layout, values, 0);
    return words;
  };
}

/**
 * Writes `values` into the words of `layout` at `baseBytes`.
 * @perFrame
 */
function writeStruct(
  words: Uint32Array,
  nestedLayout: (type: string) => Layout | undefined,
  layout: Layout,
  values: MemberValues,
  baseBytes: number
): void {
  const { members } = layout;
  for (let m = 0; m < members.length; m++) {
    const member = members[m]!;
    const value = values[member.name];
    if (value === undefined) continue;
    const at = baseBytes + member.offset;
    const nested = nestedLayout(member.type);
    if (nested && member.arraySize !== undefined) {
      const elements = value as readonly MemberValues[];
      if (elements.length > member.arraySize)
        throw new Error(`expected at most ${member.arraySize} ${member.name}, got ${elements.length}`);
      for (let index = 0; index < elements.length; index++)
        writeStruct(words, nestedLayout, nested, elements[index]!, at + index * member.stride);
      continue;
    }
    const shape = glslShapeOf(member.type);
    if (!shape || member.arraySize !== undefined)
      throw new Error(
        `expected a scalar, vector, matrix or array of struct member, got ${member.type} ${member.name}`
      );
    const isFloat = shape.scalar === 'float';
    if (typeof value !== 'object') writeLane(words, at / 4, Number(value), isFloat);
    else {
      const lanes = value as readonly number[];
      for (let index = 0; index < lanes.length; index++)
        writeLane(words, at / 4 + index, lanes[index]!, isFloat);
    }
  }
}

/** Written only by `writeLane`: a float's bits, with no float view of each struct's words. */
const FLOAT_LANE = new Float32Array(1);
const FLOAT_LANE_BITS = new Uint32Array(FLOAT_LANE.buffer);

/** @perFrame */
function writeLane(words: Uint32Array, word: number, lane: number, isFloat: boolean): void {
  if (!isFloat) {
    words[word] = lane >>> 0;
    return;
  }
  FLOAT_LANE[0] = lane;
  words[word] = FLOAT_LANE_BITS[0]!;
}

/** Where each member of `layout` starts, in words. */
export function wordOffsets(layout: Layout): ReadonlyMap<string, number> {
  return new Map(layout.members.map((member) => [member.name, member.offset / 4]));
}
