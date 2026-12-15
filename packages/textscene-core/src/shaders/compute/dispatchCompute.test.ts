import { describe, expect, it } from 'vitest';
import { compileComputeStage } from './compileCompute.js';
import { checkDispatch, ComputeDispatchError, dispatchGroups } from './dispatchCompute.js';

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

function compiled(text: string) {
  const { program, refusal } = compileComputeStage({ path: 'shader.glsl', text });
  if (!program) throw new Error(refusal.message);
  return program;
}

describe('checkDispatch on resources', () => {
  it('takes a buffer that holds no element of its runtime-sized last array, as reflection sizes it', () => {
    const program = compiled(`#version 450
layout(local_size_x = 1) in;
layout(set = 0, binding = 0, std430) buffer B { uint count; uint data[]; } b;
void main() {}
`);
    const dispatch = {
      groups: [1, 1, 1] as const,
      bindings: [{ set: 0, binding: 0, buffer: new ArrayBuffer(4) }],
    };
    expect(() => checkDispatch(program, dispatch)).not.toThrow();
  });

  it('refuses an image whose bytes are fewer than its texels take', () => {
    const program = compiled(`#version 450
layout(local_size_x = 1) in;
layout(set = 0, binding = 0, rgba32f) uniform image2D picture;
void main() {}
`);
    const image = {
      width: 4,
      height: 4,
      format: 'DATA_FORMAT_R32G32B32A32_SFLOAT',
      bytes: new ArrayBuffer(16),
    };
    const dispatch = { groups: [1, 1, 1] as const, bindings: [{ set: 0, binding: 0, image }] };
    expect(() => checkDispatch(program, dispatch)).toThrow('expected at least 256 bytes of texels, found 16');
  });
});

describe('the workgroup size', () => {
  it('keeps a specialisation id that an earlier layout declaration names', () => {
    const program = compiled(`#version 450
layout(local_size_x_id = 0) in;
layout(local_size_y = 4) in;
void main() {}
`);
    expect(program.workgroupSizeIds[0]).toBe(0);
  });
});

describe('a batch that owns its bytes', () => {
  it('keeps two bindings of one buffer apart, as the in-thread run does', () => {
    const program = compiled(`#version 450
layout(local_size_x = 1) in;
layout(set = 0, binding = 0, std430) buffer Out { uint value; } result;
layout(set = 0, binding = 1, std430) buffer In { uint value; } source;
void main() { result.value = 7u; result.value += source.value; }
`);
    const shared = new ArrayBuffer(16);
    const dispatch = {
      groups: [1, 1, 1] as const,
      bindings: [
        { set: 0, binding: 0, buffer: shared },
        { set: 0, binding: 1, buffer: shared },
      ],
    };
    const { bindings } = dispatchGroups(program, dispatch, { first: 0, end: 1 }, { ownsBytes: true });
    expect(new Uint32Array(bindings[0]!.buffer!)[0]).toBe(7);
  });
});
