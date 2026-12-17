import { describe, expect, it } from 'vitest';
import { compileComputeStage } from '../compileCompute.js';
import { dispatchCompute } from '../dispatchCompute.js';

/** Runs `body` once over a block of `items` (two structs) then `other` (four uints), all starting at 9. */
function run(body: string) {
  const text = `#version 450
layout(local_size_x = 1) in;
struct Pair { uint a; uint b; vec2 v; uint t[2]; };
layout(set = 0, binding = 0, std430) buffer Block { Pair items[2]; uint other[4]; } block;
layout(set = 0, binding = 1, std430) buffer Out { uint values[2]; } result;
void main() {
  int i = int(gl_GlobalInvocationID.x) + 5;
${body}
}
`;
  const { program, refusal } = compileComputeStage({ path: 'invalid.glsl', text });
  if (!program) throw new Error(refusal.message);
  const block = new Uint32Array(64).fill(9);
  const { bindings, invalidAccesses } = dispatchCompute(program, {
    groups: [1, 1, 1],
    bindings: [
      { set: 0, binding: 0, buffer: block.buffer },
      { set: 0, binding: 1, buffer: new ArrayBuffer(8) },
    ],
  });
  return {
    block: [...new Uint32Array((bindings[0] as { buffer: ArrayBuffer }).buffer)],
    out: [...new Uint32Array((bindings[1] as { buffer: ArrayBuffer }).buffer)],
    invalidAccesses,
  };
}

describe('an out-of-range index followed by a member', () => {
  it('writes nothing through a field', () => {
    const { block, invalidAccesses } = run('  block.items[i].b = 7u;');
    expect(block.every((word) => word === 9)).toBe(true);
    expect(invalidAccesses).toBe(1);
  });

  it('writes nothing through a swizzle of a field', () => {
    const { block } = run('  block.items[i].v.y = uintBitsToFloat(7u).x;');
    expect(block.every((word) => word === 9)).toBe(true);
  });

  it('writes nothing through a swizzle of several lanes', () => {
    const { block } = run('  block.items[i].v.yx = vec2(1.0, 2.0);');
    expect(block.every((word) => word === 9)).toBe(true);
  });

  it('writes nothing through an element of an array in a field', () => {
    const { block } = run('  block.items[i].t[1] = 7u;');
    expect(block.every((word) => word === 9)).toBe(true);
  });

  it('writes nothing through a field of a whole struct', () => {
    const { block } = run('  block.items[i] = Pair(1u, 2u, vec2(3.0), uint[2](4u, 5u));');
    expect(block.every((word) => word === 9)).toBe(true);
  });

  it('reads zero through a swizzle of several lanes and an array element', () => {
    const { out } = run(`  vec2 v = block.items[i].v.yx;
  result.values[0] = uint(v.x) + uint(v.y) + block.items[i].t[1];`);
    expect(out[0]).toBe(0);
  });

  it('writes nothing through a vector element of a field', () => {
    const { block } = run('  block.items[i].v[1] = 1.0;');
    expect(block.every((word) => word === 9)).toBe(true);
  });

  it('still runs the side effects of an inner index', () => {
    const { out } = run(`  uint k = 0u;
  result.values[0] = block.items[i].t[k++];
  result.values[1] = k;`);
    expect(out).toEqual([0, 1]);
  });

  it('still runs the side effects of an inner index of a local array', () => {
    const { out } = run(`  uint local[1][2];
  int k = 0;
  result.values[0] = local[i][k++];
  result.values[1] = uint(k);`);
    expect(out).toEqual([0, 1]);
  });

  it('reads zero through a field', () => {
    const { out, invalidAccesses } = run('  result.values[0] = block.items[i].b;');
    expect(out[0]).toBe(0);
    expect(invalidAccesses).toBeGreaterThan(0);
  });
});
