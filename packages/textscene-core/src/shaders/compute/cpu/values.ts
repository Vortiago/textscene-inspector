import type { StructNode } from '../../language/shaderTree.js';
import { elementOf, glslShapeOf } from '../../template/glslTypes.js';
import type { Value } from './lanes.js';

/** The structs a program declares by name, a block's type among them. */
export type StructOf = (type: string) => StructNode | undefined;

/** A deep copy: a store keeps its own lanes, so a later write to one place leaves the other. */
export function cloned(value: Value): Value {
  if (!Array.isArray(value)) return value;
  const copy = value.slice();
  for (let index = 0; index < copy.length; index++) {
    const part = copy[index]!;
    if (Array.isArray(part)) copy[index] = cloned(part);
  }
  return copy;
}

/** Shared and private memory start at zero; GLSL leaves them undefined, and a zero is one defined answer. */
export function zeroValue(type: string, arraySize: number | undefined, structOf: StructOf): Value {
  if (arraySize !== undefined)
    return Array.from({ length: arraySize }, () => zeroValue(type, undefined, structOf));
  const element = elementOf(type);
  if (element.arraySize !== undefined) return zeroValue(element.type, element.arraySize, structOf);
  const struct = structOf(type);
  if (struct) return struct.members.map((member) => zeroValue(member.type, member.arraySize, structOf));
  const shape = glslShapeOf(type);
  if (!shape) throw new Error(`expected a value type or a struct, got ${type}`);
  const zero = shape.scalar === 'bool' ? false : 0;
  const lanes = shape.columns * shape.rows;
  return lanes === 1 ? zero : Array<Value>(lanes).fill(zero);
}

/** `==` of two values of one type: every lane, member and element equal. */
export function equalValues(a: Value, b: Value): boolean {
  if (!Array.isArray(a) || !Array.isArray(b)) return a === b;
  return a.length === b.length && a.every((lane, index) => equalValues(lane, b[index]!));
}
