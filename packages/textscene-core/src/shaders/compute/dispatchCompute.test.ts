import { describe, expect, it } from 'vitest';
import { compileComputeStage } from './compileCompute.js';
import { checkDispatch, ComputeDispatchError } from './dispatchCompute.js';

const PARAMS = `#version 450
layout(local_size_x = 1) in;
layout(push_constant, std430) uniform Params { ivec2 size; } params;
void main() {}
`;

function program() {
  const { program, refusal } = compileComputeStage({ path: 'shader.glsl', text: PARAMS });
  if (!program) throw new Error(refusal.message);
  return program;
}

const dispatchWith = (pushConstant?: ArrayBuffer) => ({
  groups: [1, 1, 1] as const,
  bindings: [],
  pushConstant,
});

describe('checkDispatch', () => {
  it('takes a push constant block padded to 16 bytes, as Godot reflects it', () => {
    expect(() => checkDispatch(program(), dispatchWith(new ArrayBuffer(16)))).not.toThrow();
  });

  it('refuses a push constant of the block size before its padding, as Godot does', () => {
    expect(() => checkDispatch(program(), dispatchWith(new ArrayBuffer(8)))).toThrow(
      'This compute pipeline requires (16) bytes of push constant data, supplied: (8)'
    );
  });

  it('refuses a dispatch with no push constant for a program that declares one', () => {
    expect(() => checkDispatch(program(), dispatchWith())).toThrow(ComputeDispatchError);
  });
});
