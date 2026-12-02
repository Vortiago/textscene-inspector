import type { StructNode } from '../language/shaderTree.js';
import { blockLayout, type Layout } from '../template/blockLayout.js';
import { glslShapeOf } from '../template/glslTypes.js';
import type { TemplateStageNode } from '../template/templateTree.js';

/** A member's value by its name in Godot's struct: a scalar, or the lanes of a vector or a matrix. */
export type MemberValues = Readonly<Record<string, number | boolean | readonly number[]>>;

/** The std430 layout of the struct `name` of `stage`: a host lays out Godot's struct as the shader reads it. */
export function structLayout(stage: TemplateStageNode, name: string): Layout {
  const structs = new Map(
    stage.declarations.flatMap((part) => (part.kind === 'struct' ? [[part.name, part] as const] : []))
  );
  const struct = structs.get(name);
  if (!struct) throw new Error(`expected the struct ${name} in the template stage, found none`);
  const structOf = (type: string): StructNode | undefined => structs.get(type);
  return blockLayout(struct.members, 'std430', structOf);
}

/** The words of `layout` with `values` by member, zero for the others. */
export function structWords(layout: Layout): (values: MemberValues) => Uint32Array {
  return (values) => {
    const words = new Uint32Array(layout.size / 4);
    const floats = new Float32Array(words.buffer);
    for (const member of layout.members) {
      const value = values[member.name];
      if (value === undefined) continue;
      const shape = glslShapeOf(member.type);
      if (!shape || member.arraySize !== undefined)
        throw new Error(`expected a scalar, vector or matrix member, got ${member.type} ${member.name}`);
      const lanes = typeof value === 'object' ? value : [Number(value)];
      lanes.forEach((lane, index) => {
        const at = member.offset / 4 + index;
        if (shape.scalar === 'float') floats[at] = lane;
        else words[at] = lane >>> 0;
      });
    }
    return words;
  };
}

/** Where each member of `layout` starts, in words. */
export function wordOffsets(layout: Layout): ReadonlyMap<string, number> {
  return new Map(layout.members.map((member) => [member.name, member.offset / 4]));
}
