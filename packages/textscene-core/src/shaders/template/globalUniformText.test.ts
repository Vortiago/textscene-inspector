import { describe, expect, it } from 'vitest';
import type { UniformNode } from '../language/shaderTree.js';
import { instanceUniformText } from './globalUniformText.js';
import type { ModeTable } from './modeTable.js';

const TABLE = {
  global_buffer_array_variable: 'globals',
  instance_uniform_index_variable: 'ofs',
} as Pick<ModeTable, 'global_buffer_array_variable' | 'instance_uniform_index_variable'> as ModeTable;

const uniformOf = (type: UniformNode['type'], instanceIndex: number) =>
  ({ type, instanceIndex }) as UniformNode;

describe('instanceUniformText', () => {
  it("reads a vec3 at its index past the instance's first slot", () => {
    expect(instanceUniformText(uniformOf('vec3', 2), TABLE)).toBe('(globals[(ofs+2u)].xyz)');
  });

  it('reads an int through its bits', () => {
    expect(instanceUniformText(uniformOf('int', 0), TABLE)).toBe('floatBitsToInt(globals[(ofs+0u)].x)');
  });

  it('reads a mat3 from one slot per column (edge case)', () => {
    expect(instanceUniformText(uniformOf('mat3', 1), TABLE)).toBe(
      'mat3(globals[(ofs+1u)].xyz,globals[(ofs+1u)+1u].xyz,globals[(ofs+1u)+2u].xyz)'
    );
  });
});
