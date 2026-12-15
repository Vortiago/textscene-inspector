import { describe, expect, it } from 'vitest';
import { compileComputeStage } from '../compileCompute.js';

describe('resource declarations', () => {
  it('compiles many in a time that grows with their count', () => {
    const count = 30000;
    const samplers = Array.from(
      { length: count },
      (_, index) => `layout(set = 0, binding = ${index}) uniform sampler s${index};`
    ).join('\n');
    const text = `#version 450\nlayout(local_size_x = 1) in;\n${samplers}\nvoid main() {}\n`;
    const { program } = compileComputeStage({ path: 'resources.glsl', text });
    expect(program?.resources).toHaveLength(count);
  });
});
