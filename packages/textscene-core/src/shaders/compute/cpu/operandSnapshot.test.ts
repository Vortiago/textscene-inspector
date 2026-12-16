import { describe, expect, it } from 'vitest';
import { compileComputeStage } from '../compileCompute.js';
import { dispatchCompute } from '../dispatchCompute.js';

/** Runs `main` with a global `vec2 v` that `change()` writes, and returns the two floats it stores. */
function storedBy(main: string): number[] {
  const text = `#version 450
layout(local_size_x = 1) in;
layout(set = 0, binding = 0, std430) buffer Results { vec2 values; } result;
vec2 v;
vec2 change() { v.x = 9.0; return vec2(0.0); }
int changeIndex() { v.x = 9.0; return 0; }
void main() {
  v = vec2(1.0, 2.0);
${main}
}
`;
  const { program, refusal } = compileComputeStage({ path: 'operands.glsl', text });
  if (!program) throw new Error(refusal.message);
  const { bindings } = dispatchCompute(program, {
    groups: [1, 1, 1],
    bindings: [{ set: 0, binding: 0, buffer: new ArrayBuffer(8) }],
  });
  return [...new Float32Array(bindings[0]!.buffer!)];
}

describe('an operand that a later operand writes', () => {
  it('keeps the value of the left of a binary operator', () => {
    expect(storedBy('  result.values = v + change();')).toEqual([1, 2]);
  });

  it('keeps the value of an earlier constructor argument', () => {
    expect(storedBy('  vec4 r = vec4(v, change());\n  result.values = r.xy;')).toEqual([1, 2]);
  });

  it('keeps the value of an earlier built-in argument', () => {
    expect(storedBy('  result.values = max(v, change());')).toEqual([1, 2]);
  });

  it('keeps the value of a selected vector that its index writes', () => {
    expect(
      storedBy(
        '  bool pick = gl_GlobalInvocationID.x == 0u;\n  result.values = vec2((pick ? v : vec2(3.0))[changeIndex()]);'
      )
    ).toEqual([1, 1]);
  });
});
