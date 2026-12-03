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

/** Zero for a member or an array element that `values` does not give. */
export function structWords(stage: TemplateStageNode, name: string): (values: MemberValues) => Uint32Array {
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
  return (values) => {
    const words = new Uint32Array(layout.size / 4);
    writeStruct(words, new Float32Array(words.buffer), nestedLayout, layout, values, 0);
    return words;
  };
}

function writeStruct(
  words: Uint32Array,
  floats: Float32Array,
  nestedLayout: (type: string) => Layout | undefined,
  layout: Layout,
  values: MemberValues,
  baseBytes: number
): void {
  for (const member of layout.members) {
    const value = values[member.name];
    if (value === undefined) continue;
    const at = baseBytes + member.offset;
    const nested = nestedLayout(member.type);
    if (nested && member.arraySize !== undefined) {
      const elements = value as readonly MemberValues[];
      if (elements.length > member.arraySize)
        throw new Error(`expected at most ${member.arraySize} ${member.name}, got ${elements.length}`);
      elements.forEach((element, index) =>
        writeStruct(words, floats, nestedLayout, nested, element, at + index * member.stride)
      );
      continue;
    }
    const shape = glslShapeOf(member.type);
    if (!shape || member.arraySize !== undefined)
      throw new Error(
        `expected a scalar, vector, matrix or array of struct member, got ${member.type} ${member.name}`
      );
    const lanes = typeof value === 'object' ? (value as readonly number[]) : [Number(value)];
    lanes.forEach((lane, index) => {
      if (shape.scalar === 'float') floats[at / 4 + index] = lane;
      else words[at / 4 + index] = lane >>> 0;
    });
  }
}

/** Where each member of `layout` starts, in words. */
export function wordOffsets(layout: Layout): ReadonlyMap<string, number> {
  return new Map(layout.members.map((member) => [member.name, member.offset / 4]));
}
