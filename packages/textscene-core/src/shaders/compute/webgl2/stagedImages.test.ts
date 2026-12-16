import { describe, expect, it } from 'vitest';
import { compileComputeStage } from '../compileCompute.js';
import type { ComputeDispatch } from '../dispatchTypes.js';
import { STAGED_TEXEL_BYTES, stagedBytes, stagingReason } from './stagedImages.js';
import { webgl2Plan } from './webgl2Plan.js';

const TEXT = `#version 450
layout(local_size_x = 1) in;
layout(set = 0, binding = 0, r8) uniform restrict writeonly image2D dest;
void main() {
  imageStore(dest, ivec2(gl_GlobalInvocationID.xy), vec4(1.0));
}
`;

function planned() {
  const { program, refusal } = compileComputeStage({ path: 'staged.glsl', text: TEXT });
  if (!program) throw new Error(refusal.message);
  const plan = webgl2Plan(program);
  if (!('draws' in plan)) throw new Error(plan.reason);
  return { program, draws: plan.draws };
}

const dispatchOf = (side: number): ComputeDispatch => ({
  groups: [1, 1, 1],
  bindings: [
    {
      set: 0,
      binding: 0,
      image: {
        width: side,
        height: side,
        format: 'DATA_FORMAT_R8_UNORM',
        bytes: new ArrayBuffer(side * side),
      },
    },
  ],
});

describe('the images a dispatch stages on the GPU', () => {
  const { program, draws } = planned();

  it('runs a dispatch whose images fit the staging budget as float textures', () => {
    expect(stagingReason(draws, program, dispatchOf(1024), 0)).toBeUndefined();
  });

  it('leaves a dispatch whose images pass the budget as float textures to the CPU path', () => {
    expect(stagingReason(draws, program, dispatchOf(4096), 0)).toBe(
      'its images take 536870912 bytes as float textures and targets, past 268435456'
    );
  });

  it("leaves a dispatch to the CPU path whose images and the program's tables together pass the budget", () => {
    expect(stagingReason(draws, program, dispatchOf(2048), 2 ** 27 + 1)).toBe(
      'its images take 134217728 bytes as float textures and targets, and its tables 134217729, past 268435456'
    );
  });
});

describe('stagedBytes', () => {
  const { program, draws } = planned();

  it('counts a stored image twice, as a texture and as a target', () => {
    expect(stagedBytes(draws, program, dispatchOf(4))).toBe(4 * 4 * STAGED_TEXEL_BYTES * 2);
  });

  it('counts an image no draw stores once', () => {
    expect(stagedBytes([], program, dispatchOf(4))).toBe(4 * 4 * STAGED_TEXEL_BYTES);
  });

  it('counts no byte for a dispatch that binds no image', () => {
    expect(stagedBytes(draws, program, { groups: [1, 1, 1], bindings: [] })).toBe(0);
  });
});
