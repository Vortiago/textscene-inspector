import { describe, expect, it } from 'vitest';
import { compileComputeStage } from '../compileCompute.js';
import { dispatchCompute } from '../dispatchCompute.js';

/** Runs `body` once with `N` specialised to 4 and returns the two uints it writes. */
function resultsOf(declarations: string, body: string): number[] {
  const text = `#version 450
layout(local_size_x = 1) in;
layout(constant_id = 0) const int N = 2;
${declarations}
layout(set = 0, binding = 0, std430) buffer Results { uint values[2]; } result;
void main() {
${body}
}
`;
  const { program, refusal } = compileComputeStage({ path: 'specialisedSize.glsl', text });
  if (!program) throw new Error(refusal.message);
  const { bindings } = dispatchCompute(program, {
    groups: [1, 1, 1],
    bindings: [{ set: 0, binding: 0, buffer: new ArrayBuffer(8) }],
    specialization: [{ id: 0, value: 4 }],
  });
  return [...new Uint32Array(bindings[0]!.buffer!)];
}

describe('an array sized by a specialisation constant', () => {
  it('holds the specialised count for a shared array', () => {
    const values = resultsOf(
      'shared uint items[N];',
      'items[3] = 7u; result.values[0] = items[3]; result.values[1] = uint(items.length());'
    );
    expect(values).toEqual([7, 4]);
  });

  it('holds the specialised count for a local array', () => {
    const values = resultsOf(
      '',
      'uint items[N]; items[3] = 7u; result.values[0] = items[3]; result.values[1] = uint(items.length());'
    );
    expect(values).toEqual([7, 4]);
  });
});
