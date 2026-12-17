import { describe, expect, it } from 'vitest';
import { compileComputeStage } from './compileCompute.js';
import { checkDispatch, ComputeDispatchError } from './checkDispatch.js';
import { declaredDispatch } from './computeProgram.js';
import { StepLimitError } from './cpu/frame.js';
import {
  dispatchChecked,
  dispatchCompute,
  dispatchGroups,
  groupCountOf,
  invocationCount,
  withBindingBytes,
} from './dispatchCompute.js';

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

  it('refuses a push constant for a program that declares none, as Godot does', () => {
    const none = compiled('#version 450\nlayout(local_size_x = 1) in;\nvoid main() {}\n');
    expect(() => checkDispatch(none, dispatchWith(new ArrayBuffer(16)))).toThrow(
      'This compute pipeline requires (0) bytes of push constant data, supplied: (16)'
    );
  });

  it('refuses a group list of other than three counts in one problem, before it reads the counts', () => {
    const groups = new Array(100_000).fill(0) as unknown as readonly [number, number, number];
    const error = (() => {
      try {
        checkDispatch(program(), { ...dispatchWith(new ArrayBuffer(16)), groups });
      } catch (thrown) {
        return thrown as ComputeDispatchError;
      }
    })();
    expect(error?.problems).toEqual(['expected 3 group counts, found 100000']);
  });

  it.each([Number.NaN, Number.POSITIVE_INFINITY, 0, -1])('refuses a step limit of %s', (stepLimit) => {
    expect(() => checkDispatch(program(), { ...dispatchWith(new ArrayBuffer(16)), stepLimit })).toThrow(
      `expected a step limit of a finite number above 0, found ${stepLimit}`
    );
  });

  it('refuses a program of too many images before it reads a bound image', () => {
    const text = `#version 450
layout(local_size_x = 1) in;
layout(set = 0, binding = 0) uniform sampler2D textures[20000];
layout(set = 1, binding = 0, std430) buffer Results { float value; } result;
void main() { result.value = texelFetch(textures[0], ivec2(0), 0).r; }
`;
    const { program: arrays } = compileComputeStage({ path: 'arrays.glsl', text });
    const unread = Object.defineProperty({}, 'width', {
      get: () => {
        throw new Error('expected no read of a bound image');
      },
    });
    const dispatch = {
      groups: [1, 1, 1] as const,
      bindings: [
        { set: 0, binding: 0, images: new Array(20_000).fill(unread) },
        { set: 1, binding: 0, buffer: new ArrayBuffer(4) },
      ],
    };
    expect(() => dispatchCompute(arrays!, dispatch)).toThrow(
      'expected at most 16384 images in a dispatch, found 20000'
    );
  });

  it('refuses a dispatch whose slots copy more bytes than it may bind, one buffer at many slots', () => {
    const text = `#version 450
layout(local_size_x = 1) in;
${Array.from({ length: 300 }, (_, slot) => `layout(set = 0, binding = ${slot}, std430) buffer B${slot} { float v; } b${slot};`).join('\n')}
void main() { b0.v = 1.0; }
`;
    const { program: many } = compileComputeStage({ path: 'aliases.glsl', text });
    const shared = new ArrayBuffer(2 ** 20);
    const bindings = Array.from({ length: 300 }, (_, binding) => ({ set: 0, binding, buffer: shared }));
    expect(() => checkDispatch(many!, { groups: [1, 1, 1] as const, bindings })).toThrow(
      `expected at most ${2 ** 28} bytes bound in a dispatch, found ${300 * 2 ** 20}`
    );
  });

  it('refuses a dispatch whose bindings at no slot pass the bytes it may bind, as a worker copies them too', () => {
    const unused = { set: 9, binding: 0, buffer: new ArrayBuffer(2 ** 28 + 4) };
    const dispatch = { ...dispatchWith(new ArrayBuffer(16)) };
    expect(() => checkDispatch(program(), { ...dispatch, bindings: [...dispatch.bindings, unused] })).toThrow(
      `expected at most ${2 ** 28} bytes bound in a dispatch, found ${2 ** 28 + 4}`
    );
  });

  it('refuses a step limit past the most a run may spend', () => {
    const stepLimit = Number.MAX_VALUE;
    expect(() => checkDispatch(program(), { ...dispatchWith(new ArrayBuffer(16)), stepLimit })).toThrow(
      `expected a step limit of at most ${2 ** 32}, found ${stepLimit}`
    );
  });

  it('refuses a push constant over 128 bytes, as Godot does', () => {
    expect(() => checkDispatch(program(), dispatchWith(new ArrayBuffer(144)))).toThrow(
      "Push constants can't be bigger than 128 bytes to maintain compatibility."
    );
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
    expect(() => checkDispatch(program, dispatch)).toThrow('expected 256 bytes of texels, found 16');
  });

  it('refuses an image whose bytes are more than its texels take, as Godot does', () => {
    const program = compiled(`#version 450
layout(local_size_x = 1) in;
layout(set = 0, binding = 0, r32f) uniform image2D picture;
void main() {}
`);
    const image = { width: 2, height: 2, format: 'DATA_FORMAT_R32_SFLOAT', bytes: new ArrayBuffer(20) };
    const dispatch = { groups: [1, 1, 1] as const, bindings: [{ set: 0, binding: 0, image }] };
    expect(() => checkDispatch(program, dispatch)).toThrow('expected 16 bytes of texels, found 20');
  });
});

describe('checkDispatch on image dimensions', () => {
  const program = () =>
    compiled(`#version 450
layout(local_size_x = 1) in;
layout(set = 0, binding = 0, rgba32f) uniform image2D picture;
void main() {}
`);
  const dispatchOf = (width: number, height: number) => ({
    groups: [1, 1, 1] as const,
    bindings: [
      {
        set: 0,
        binding: 0,
        image: { width, height, format: 'DATA_FORMAT_R32G32B32A32_SFLOAT', bytes: new ArrayBuffer(16) },
      },
    ],
  });

  it.each([
    ['a negative width', -4, 1, 'expected a width of 1 or more, found -4'],
    ['a zero height', 1, 0, 'expected a height of 1 or more, found 0'],
    ['a fractional width', 1.5, 1, 'expected a width of 1 or more, found 1.5'],
  ])('refuses %s, as Godot does', (_name, width, height, message) => {
    expect(() => checkDispatch(program(), dispatchOf(width, height))).toThrow(message);
  });
});

describe('checkDispatch on a multisample texture', () => {
  const program = () =>
    compiled(`#version 450
layout(local_size_x = 1) in;
layout(set = 0, binding = 0) uniform sampler2DMS source;
void main() {}
`);
  const dispatchOf = (byteLength: number, samples?: number) => ({
    groups: [1, 1, 1] as const,
    bindings: [
      {
        set: 0,
        binding: 0,
        image: {
          width: 2,
          height: 2,
          format: 'DATA_FORMAT_R32_SFLOAT',
          samples,
          bytes: new ArrayBuffer(byteLength),
        },
      },
    ],
  });

  it('takes the bytes of every sample of every texel', () => {
    expect(() => checkDispatch(program(), dispatchOf(2 * 2 * 4 * 4, 4))).not.toThrow();
  });

  it('refuses the bytes of one sample when the texture holds four', () => {
    expect(() => checkDispatch(program(), dispatchOf(2 * 2 * 4, 4))).toThrow(
      'expected 64 bytes of texels, found 16'
    );
  });

  it('counts one sample when the image gives no sample count', () => {
    expect(() => checkDispatch(program(), dispatchOf(2 * 2 * 4))).not.toThrow();
  });

  it('refuses several samples for a texture that is not multisample', () => {
    const flat = compiled(`#version 450
layout(local_size_x = 1) in;
layout(set = 0, binding = 0) uniform sampler2D source;
void main() {}
`);
    expect(() => checkDispatch(flat, dispatchOf(1024, 4))).toThrow(
      'expected 1 sample for a sampler2D, found 4'
    );
  });

  it('counts the layers of a multisample array in the bytes', () => {
    const layered = compiled(`#version 450
layout(local_size_x = 1) in;
layout(set = 0, binding = 0) uniform sampler2DMSArray source;
void main() {}
`);
    const image = { width: 2, height: 2, depth: 3, format: 'DATA_FORMAT_R32_SFLOAT', samples: 4 };
    const bindings = (byteLength: number) => [
      { set: 0, binding: 0, image: { ...image, bytes: new ArrayBuffer(byteLength) } },
    ];
    expect(() =>
      checkDispatch(layered, { groups: [1, 1, 1], bindings: bindings(2 * 2 * 3 * 4 * 4) })
    ).not.toThrow();
    expect(() => checkDispatch(layered, { groups: [1, 1, 1], bindings: bindings(2 * 2 * 4 * 4) })).toThrow(
      'expected 192 bytes of texels, found 64'
    );
  });

  it.each([0, 1.5, 3, 128])('refuses %s samples, which Godot has no sample count for', (samples) => {
    expect(() => checkDispatch(program(), dispatchOf(1024, samples))).toThrow(
      `expected 1, 2, 4, 8, 16, 32 or 64 samples, found ${samples}`
    );
  });
});

describe('checkDispatch on a cube image', () => {
  const program = () =>
    compiled(`#version 450
layout(local_size_x = 1) in;
layout(set = 0, binding = 0, r32f) uniform imageCube faces;
void main() {}
`);
  const dispatchOf = (width: number, height: number, depth: number) => ({
    groups: [1, 1, 1] as const,
    bindings: [
      {
        set: 0,
        binding: 0,
        image: {
          width,
          height,
          depth,
          format: 'DATA_FORMAT_R32_SFLOAT',
          bytes: new ArrayBuffer(width * height * depth * 4),
        },
      },
    ],
  });

  it('takes six square faces', () => {
    expect(() => checkDispatch(program(), dispatchOf(2, 2, 6))).not.toThrow();
  });

  it('refuses a layer count that is not a multiple of 6, as Godot does', () => {
    expect(() => checkDispatch(program(), dispatchOf(2, 2, 4))).toThrow(
      'expected a multiple of 6 layers in a cube, found 4'
    );
  });

  it('refuses faces that are not square, as Godot does', () => {
    expect(() => checkDispatch(program(), dispatchOf(2, 4, 6))).toThrow(
      'expected square cube faces, found 2 by 4'
    );
  });
});

describe('checkDispatch on image types Godot binds differently', () => {
  const dispatchOf = (width: number, height: number, depth = 1) => ({
    groups: [1, 1, 1] as const,
    bindings: [
      {
        set: 0,
        binding: 0,
        image: {
          width,
          height,
          depth,
          format: 'DATA_FORMAT_R32_SFLOAT',
          bytes: new ArrayBuffer(width * height * depth * 4),
        },
      },
    ],
  });
  const declaring = (type: string) =>
    compiled(`#version 450
layout(local_size_x = 1) in;
layout(set = 0, binding = 0, r32f) uniform ${type} source;
void main() {}
`);

  it('refuses an imageBuffer, which Godot 4.6.3 cannot bind', () => {
    expect(() => checkDispatch(declaring('imageBuffer'), dispatchOf(4, 1))).toThrow(
      'expected an image type Godot 4.6.3 binds, found imageBuffer'
    );
  });

  it.each([
    ['image1D', 4, 3, 1, 4],
    ['image1DArray', 4, 3, 2, 8],
    ['image2D', 2, 2, 3, 4],
  ])('reads an %s of %s by %s by %s as Godot sizes it, %s texels', (type, width, height, depth, texels) => {
    const program = declaring(type);
    const given = dispatchOf(width, height, depth);
    const image = given.bindings[0]!.image;
    const dispatch = {
      ...given,
      bindings: [{ ...given.bindings[0]!, image: { ...image, bytes: new ArrayBuffer(texels * 4) } }],
    };
    expect(() => checkDispatch(program, declaredDispatch(program, dispatch))).not.toThrow();
  });
});

describe('a dispatch whose specialisation resizes a buffer', () => {
  it('refuses a buffer smaller than the specialised layout before the run reads past it', () => {
    const sized = compiled(`#version 450
layout(local_size_x = 1) in;
layout(constant_id = 0) const uint N = 1u;
layout(set = 0, binding = 0, std430) buffer Data { float values[N]; } data;
void main() { data.values; }
`);
    const dispatch = {
      groups: [1, 1, 1] as const,
      bindings: [{ set: 0, binding: 0, buffer: new ArrayBuffer(4) }],
      specialization: [{ id: 0, value: 50_000_000 }],
    };
    expect(() => dispatchGroups(sized, dispatch, { first: 0, end: 1 })).toThrow(
      'set 0, binding 0 (data): expected at least 200000000 bytes, found 4'
    );
  });
});

describe('the bytes a dispatch binds', () => {
  it('counts an image a buffer binding also carries, as a worker copies it too', () => {
    const image = {
      format: 'DATA_FORMAT_R32_SFLOAT',
      width: 2 ** 14,
      height: 2 ** 12,
      bytes: new ArrayBuffer(2 ** 28),
    };
    const dispatch = { ...dispatchWith(new ArrayBuffer(16)) };
    const mixed = { set: 9, binding: 0, buffer: new ArrayBuffer(4), image };
    expect(() => checkDispatch(program(), { ...dispatch, bindings: [mixed] })).toThrow(
      `expected at most ${2 ** 28} bytes bound in a dispatch, found ${2 ** 28 + 4}`
    );
  });
});

describe('a binding that carries a field its slot does not read', () => {
  it('returns the buffer the run wrote, not the image beside it', () => {
    const writer = compiled(`#version 450
layout(local_size_x = 1) in;
layout(set = 0, binding = 0, std430) buffer Data { float value; } data;
void main() { data.value = 2.0; }
`);
    const image = { format: 'DATA_FORMAT_R32_SFLOAT', width: 1, height: 1, bytes: new ArrayBuffer(4) };
    const result = dispatchCompute(writer, {
      groups: [1, 1, 1],
      bindings: [{ set: 0, binding: 0, buffer: new ArrayBuffer(4), image }],
    });
    expect(new Float32Array(result.bindings[0]!.buffer!)[0]).toBe(2);
  });
});

describe('a specialisation id given twice', () => {
  const counted = () =>
    compiled(`#version 450
layout(local_size_x = 1) in;
layout(constant_id = 1) const int COUNT = 1;
void main() {}
`);

  it('refuses a first value of the wrong type, as Godot checks the first', () => {
    const dispatch = {
      groups: [1, 1, 1] as const,
      bindings: [],
      specialization: [
        { id: 1, value: true },
        { id: 1, value: 2 },
      ],
    };
    expect(() => dispatchCompute(counted(), dispatch)).toThrow(
      'Specialization constant provided for id (1) is of the wrong type.'
    );
  });
});

describe('checkDispatch on specialisation constants', () => {
  const program = () =>
    compiled(`#version 450
layout(local_size_x = 1) in;
layout(constant_id = 0) const bool FLAG = false;
layout(constant_id = 1) const int COUNT = 1;
layout(constant_id = 2) const float SCALE = 1.0;
void main() {}
`);
  const dispatchOf = (id: number, value: number | boolean) => ({
    groups: [1, 1, 1] as const,
    bindings: [],
    specialization: [{ id, value }],
  });

  it.each([
    ['a number for a bool', 0, 1],
    ['a bool for an int', 1, true],
    ['a fraction for an int', 1, 1.5],
    ['a bool for a float', 2, false],
  ])('refuses %s, as Godot does', (_name, id, value) => {
    expect(() => checkDispatch(program(), dispatchOf(id, value))).toThrow(
      `Specialization constant provided for id (${id}) is of the wrong type.`
    );
  });

  it.each([
    [0, true],
    [1, -3],
    [2, 0.25],
    [2, 2],
  ])('takes a value of the type of constant %s', (id, value) => {
    expect(() => checkDispatch(program(), dispatchOf(id, value))).not.toThrow();
  });

  it('refuses a bool for a workgroup size', () => {
    const sized = compiled('#version 450\nlayout(local_size_x_id = 3) in;\nvoid main() {}\n');
    expect(() => checkDispatch(sized, dispatchOf(3, true))).toThrow(
      'Specialization constant provided for id (3) is of the wrong type.'
    );
  });

  it('ignores the type of a value for an id the program does not declare', () => {
    expect(() => checkDispatch(program(), dispatchOf(9, true))).not.toThrow();
  });
});

describe('the workgroup size', () => {
  it('keeps a specialisation id that an earlier layout declaration names', () => {
    const program = compiled(`#version 450
layout(local_size_x_id = 0) in;
layout(local_size_y = 4) in;
void main() {}
`);
    expect(program.workgroup[0].id).toBe(0);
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

describe('two images declared at one binding', () => {
  it('share the bytes, so a store through either one survives', () => {
    const { program, refusal } = compileComputeStage({
      path: 'shader.glsl',
      text: `#version 450
layout(local_size_x = 1) in;
layout(set = 0, binding = 0, r32ui) uniform uimage2D first;
layout(set = 0, binding = 0, r32ui) uniform uimage2D second;
void main() {
  imageStore(first, ivec2(0, 0), uvec4(2u));
  imageStore(second, ivec2(1, 0), uvec4(9u));
}
`,
    });
    if (!program) throw new Error(refusal.message);
    const image = { width: 2, height: 1, format: 'DATA_FORMAT_R32_UINT', bytes: new ArrayBuffer(8) };
    const { bindings } = dispatchGroups(
      program,
      { groups: [1, 1, 1], bindings: [{ set: 0, binding: 0, image }] },
      { first: 0, end: 1 }
    );
    expect([...new Uint32Array(bindings[0]!.image!.bytes)]).toEqual([2, 9]);
  });
});

describe('the step limit of a loop-free main', () => {
  const EMPTY = `#version 450
layout(local_size_x = 1024) in;
void main() {}
`;

  it('charges one step per invocation, so a vast dispatch of an empty main stops at the limit', () => {
    const empty = compiled(EMPTY);
    const dispatch = { groups: [65_535, 65_535, 65_535] as const, bindings: [], stepLimit: 4096 };
    expect(() => dispatchGroups(empty, dispatch, { first: 0, end: 65_535 })).toThrow(StepLimitError);
  });
});

describe('the count helpers of a dispatch', () => {
  it('groupCountOf multiplies the groups of the three axes', () => {
    expect(groupCountOf({ groups: [2, 3, 4], bindings: [] })).toBe(24);
  });

  it('groupCountOf gives one for one group', () => {
    expect(groupCountOf({ groups: [1, 1, 1], bindings: [] })).toBe(1);
  });

  it('invocationCount multiplies the workgroup size by the groups', () => {
    expect(invocationCount([4, 2, 1], 3)).toBe(24);
  });

  it('invocationCount gives zero for no groups', () => {
    expect(invocationCount([8, 8, 1], 0)).toBe(0);
  });
});

describe('withBindingBytes', () => {
  const image = (bytes: ArrayBuffer) => ({ width: 1, height: 1, format: 'DATA_FORMAT_R8_UNORM', bytes });
  const doubled = (original: ArrayBuffer) => new ArrayBuffer(original.byteLength * 2);

  it('replaces the bytes of a buffer', () => {
    const given = { set: 0, binding: 1, buffer: new ArrayBuffer(4) };
    expect(withBindingBytes(given, doubled)).toEqual({ ...given, buffer: new ArrayBuffer(8) });
  });

  it('replaces the bytes of an image and keeps its other fields', () => {
    const given = { set: 0, binding: 0, image: image(new ArrayBuffer(1)) };
    expect(withBindingBytes(given, doubled).image).toEqual({ ...given.image, bytes: new ArrayBuffer(2) });
  });

  it('replaces the bytes of each image of an array, passing its element', () => {
    const given = { set: 0, binding: 0, images: [image(new ArrayBuffer(1)), image(new ArrayBuffer(2))] };
    const elements: number[] = [];
    const result = withBindingBytes(given, (original, element) => {
      elements.push(element);
      return doubled(original);
    });
    expect(elements).toEqual([0, 1]);
    expect(result.images?.map(({ bytes }) => bytes.byteLength)).toEqual([2, 4]);
  });

  it('leaves a sampler as it is', () => {
    const given = { set: 0, binding: 0, sampler: { filter: 'linear' as const, repeat: 'repeat' as const } };
    expect(withBindingBytes(given, doubled)).toBe(given);
  });

  it('takes the other fields from the base when one is given', () => {
    const given = { set: 0, binding: 2, buffer: new ArrayBuffer(4) };
    const base = { set: 9, binding: 9, buffer: new ArrayBuffer(1) };
    expect(withBindingBytes(given, doubled, base)).toEqual({ ...base, buffer: new ArrayBuffer(8) });
  });
});

describe('running a dispatch on the CPU in this thread', () => {
  const WRITES = `#version 450
layout(local_size_x = 2) in;
layout(set = 0, binding = 0, std430) buffer Results { uint values[]; } result;
void main() { result.values[gl_GlobalInvocationID.x] = gl_GlobalInvocationID.x + 10u; }
`;

  const writer = () => compiled(WRITES);
  const dispatchOver = (groups: number, bytes: number) => ({
    groups: [groups, 1, 1] as const,
    bindings: [{ set: 0, binding: 0, buffer: new ArrayBuffer(bytes) }],
  });
  const valuesOf = (buffer: ArrayBuffer | undefined) => [...new Uint32Array(buffer!)];

  it('dispatchChecked runs every group and names the CPU path', () => {
    const result = dispatchChecked(writer(), dispatchOver(2, 16));
    expect(result.path).toBe('cpu');
    expect(result.statistics).toMatchObject({ groups: 2, invocations: 4 });
    expect(valuesOf(result.bindings[0]!.buffer)).toEqual([10, 11, 12, 13]);
  });

  it('dispatchChecked leaves the caller’s buffer as it was', () => {
    const dispatch = dispatchOver(1, 16);
    dispatchChecked(writer(), dispatch);
    expect(valuesOf(dispatch.bindings[0]!.buffer)).toEqual([0, 0, 0, 0]);
  });

  it('dispatchCompute checks the dispatch, then runs it', () => {
    const result = dispatchCompute(writer(), dispatchOver(1, 16));
    expect(valuesOf(result.bindings[0]!.buffer)).toEqual([10, 11, 0, 0]);
  });

  it('dispatchCompute refuses a dispatch with a buffer too small for the block, before it runs', () => {
    const program = compiled(WRITES.replace('values[]', 'values[4]'));
    expect(() => dispatchCompute(program, dispatchOver(1, 4))).toThrow(ComputeDispatchError);
  });

  it('dispatchCompute refuses a dispatch of no groups', () => {
    expect(() => dispatchCompute(writer(), dispatchOver(0, 16))).toThrow(
      'expected 1 or more X groups, found 0'
    );
  });

  it('dispatchCompute ignores a specialisation id the program does not declare', () => {
    const dispatch = { ...dispatchOver(1, 16), specialization: [{ id: 99, value: true }] };
    expect(() => dispatchCompute(writer(), dispatch)).not.toThrow();
  });
});
