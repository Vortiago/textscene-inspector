import type { UniformNode, ValueType } from '../language/shaderTree.js';
import { shapeOf } from '../language/types.js';
import { godotId } from './godotIds.js';
import type { ModeTable } from './modeTable.js';

const SWIZZLES = ['x', 'xy', 'xyz', 'xyzw'];

/** `_get_global_shader_uniform_from_type_and_index` (`shader_compiler.cpp:384-446`). */
function bufferText(buffer: string, index: string, type: ValueType): string {
  const { scalar, lanes, columns } = shapeOf(type)!;
  const slot = (offset: number) => `${buffer}[${index}${offset === 0 ? '' : `+${offset}u`}]`;
  if (columns !== undefined) {
    const rows = lanes / columns;
    const parts = Array.from({ length: columns }, (_, column) => `${slot(column)}.${SWIZZLES[rows - 1]}`);
    return `${type}(${parts.join(',')})`;
  }
  const read = `${slot(0)}.${SWIZZLES[lanes - 1]}`;
  switch (scalar) {
    case 'bool':
      return `${type}(floatBitsToUint(${read}))`;
    case 'int':
      return `floatBitsToInt(${read})`;
    case 'uint':
      return `floatBitsToUint(${read})`;
    case 'float':
      return `(${read})`;
  }
}

/** An `instance` uniform's read, at its index past the instance's own (`shader_compiler.cpp:951-954`). */
export function instanceUniformText(uniform: UniformNode, table: ModeTable): string {
  const index = `(${table.instance_uniform_index_variable}+${uniform.instanceIndex}u)`;
  return bufferText(table.global_buffer_array_variable, index, uniform.type);
}

/** A `global` uniform's read, at the slot its material member holds (`shader_compiler.cpp:947-950`). */
export function globalUniformText(uniform: UniformNode, table: ModeTable): string {
  return bufferText(table.global_buffer_array_variable, godotId(uniform.name), uniform.type);
}
