import { describe, expect, it } from 'vitest';
import { compileComputeStage } from './compileCompute.js';

const compiled = (declarations: readonly string[]) =>
  compileComputeStage({
    path: 'declarations.glsl',
    text: `#version 450\nlayout(local_size_x = 1) in;\n${declarations.join('\n')}\nvoid main() {}\n`,
  });

const numbered = (count: number, declaration: (index: number) => string) =>
  Array.from({ length: count }, (_, index) => declaration(index + 1));

describe('many declarations compile in a time that grows with their count', () => {
  it('of resources', () => {
    const samplers = numbered(
      30000,
      (index) => `layout(set = 0, binding = ${index}) uniform sampler s${index};`
    );
    expect(compiled(samplers).program?.resources).toHaveLength(30000);
  });

  it('of overloads of one function', () => {
    const prototypes = numbered(20000, (index) => `void f(float a[${index}]);`);
    expect(compiled(prototypes).program).toBeDefined();
  });
});
