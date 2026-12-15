import { describe, expect, it } from 'vitest';
import { compileComputeStage } from '../compileCompute.js';
import { dispatchCompute } from '../dispatchCompute.js';

const BARRIER_IN_SWITCH = `#version 450
layout(local_size_x = 2) in;
layout(set = 0, binding = 0, std430) buffer Results { uint values[2]; } result;
shared uint lanes[2];
void main() {
  uint lane = gl_LocalInvocationID.x;
  lanes[lane] = lane + 10u;
  switch (1) {
    case 1:
      barrier();
      result.values[lane] = lanes[1u - lane];
      break;
  }
}
`;

describe('a barrier', () => {
  it('waits inside a switch, so each lane reads what the other wrote', () => {
    const { program, refusal } = compileComputeStage({ path: 'switch.glsl', text: BARRIER_IN_SWITCH });
    if (!program) throw new Error(refusal.message);
    const { bindings } = dispatchCompute(program, {
      groups: [1, 1, 1],
      bindings: [{ set: 0, binding: 0, buffer: new ArrayBuffer(8) }],
    });
    expect([...new Uint32Array(bindings[0]!.buffer!)]).toEqual([11, 10]);
  });
});

/** `count` helpers declared first and defined in call order, so `f0` reaches the barrier through each. */
function barrierChain(count: number): string {
  const names = Array.from({ length: count }, (_, index) => `f${index}`);
  const declared = names.map((name) => `void ${name}();`).join('\n');
  const defined = names
    .map((name, index) => `void ${name}() { ${index + 1 < count ? `f${index + 1}();` : 'barrier();'} }`)
    .join('\n');
  return `#version 450
layout(local_size_x = 2) in;
layout(set = 0, binding = 0, std430) buffer Results { uint values[2]; } result;
shared uint lanes[2];
${declared}
${defined}
void main() {
  uint lane = gl_LocalInvocationID.x;
  lanes[lane] = lane + 10u;
  f0();
  result.values[lane] = lanes[1u - lane];
}
`;
}

describe('a barrier reached through called functions', () => {
  it('waits when main reaches it through a chain declared ahead of its bodies', () => {
    const { program, refusal } = compileComputeStage({ path: 'chain.glsl', text: barrierChain(3) });
    if (!program) throw new Error(refusal.message);
    const { bindings } = dispatchCompute(program, {
      groups: [1, 1, 1],
      bindings: [{ set: 0, binding: 0, buffer: new ArrayBuffer(8) }],
    });
    expect([...new Uint32Array(bindings[0]!.buffer!)]).toEqual([11, 10]);
  });
});
