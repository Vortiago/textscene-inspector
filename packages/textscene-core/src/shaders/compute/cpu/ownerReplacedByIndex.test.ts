import { describe, expect, it } from 'vitest';
import { compileComputeStage } from '../compileCompute.js';
import { dispatchCompute } from '../dispatchCompute.js';

/** The floats `main` leaves in `r.v`, after `replace()` assigns a whole new value to the array `a`. */
function resultOf(main: string): number[] {
  const text = `#version 450
layout(local_size_x = 1) in;
layout(set = 0, binding = 0, std430) buffer Data { float v[2]; } r;
float a[2];
int replace() { a = float[2](4.0, 5.0); return 0; }
void main() {
  a = float[2](1.0, 2.0);
${main}
}
`;
  const { program, refusal } = compileComputeStage({ path: 'replace.glsl', text });
  if (!program) throw new Error(refusal.message);
  const { bindings } = dispatchCompute(program, {
    groups: [1, 1, 1],
    bindings: [{ set: 0, binding: 0, buffer: new ArrayBuffer(8) }],
  });
  return [...new Float32Array((bindings[0] as { buffer: ArrayBuffer }).buffer)];
}

describe('an index that replaces the array it indexes', () => {
  it('writes into the array the index left behind', () => {
    expect(resultOf('  a[replace()] = 9.0;\n  r.v[0] = a[0];\n  r.v[1] = a[1];')).toEqual([9, 5]);
  });

  it('reads from the array the index left behind', () => {
    expect(resultOf('  r.v[0] = a[replace()];')).toEqual([4, 0]);
  });
});
