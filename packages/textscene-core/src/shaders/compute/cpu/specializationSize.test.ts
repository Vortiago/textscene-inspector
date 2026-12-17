import { describe, expect, it } from 'vitest';
import { compileComputeStage } from '../compileCompute.js';
import { dispatchCompute } from '../dispatchCompute.js';
import type { ComputeBinding as Binding } from '../dispatchTypes.js';

/** Runs `body` once with `N` specialised to 4 and returns the two uints it writes. */
function resultsOf(declarations: string, body: string, extraBindings: Binding[] = []): number[] {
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
    bindings: [{ set: 0, binding: 0, buffer: new ArrayBuffer(8) }, ...extraBindings],
    specialization: [{ id: 0, value: 4 }],
  });
  const results = bindings.find((binding) => binding.binding === 0)!;
  return [...new Uint32Array(results.buffer!)];
}

describe('an array sized by a specialisation constant', () => {
  it('holds the specialised count for a shared array', () => {
    const values = resultsOf(
      'shared uint items[N];',
      'uint i = 3u; items[i] = 7u; result.values[0] = items[i]; result.values[1] = uint(items.length());'
    );
    expect(values).toEqual([7, 4]);
  });

  it('holds the specialised count for a local array', () => {
    const values = resultsOf(
      '',
      'uint i = 3u; uint items[N]; items[i] = 7u; result.values[0] = items[i]; result.values[1] = uint(items.length());'
    );
    expect(values).toEqual([7, 4]);
  });

  it('holds the specialised count for a buffer array', () => {
    const values = resultsOf(
      'layout(set = 0, binding = 1, std430) buffer Items { uint a[N]; } items;',
      'uint i = 3u; items.a[i] = 7u; result.values[0] = items.a[i]; result.values[1] = uint(items.a.length());',
      [{ set: 0, binding: 1, buffer: new ArrayBuffer(16) }]
    );
    expect(values).toEqual([7, 4]);
  });
});
