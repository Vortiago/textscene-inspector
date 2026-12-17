import { describe, expect, it } from 'vitest';
import { parseTemplateStage } from '../template/parseTemplate.js';
import { preprocess } from '../template/preprocess.js';
import { compileComputeStage } from './compileCompute.js';
import {
  computeProgram,
  declaredDispatch,
  specialisedWorkgroupSize,
  specializationValuesOf,
  structsOf,
  workgroupSizeOf,
} from './computeProgram.js';
import { ComputeRefusal } from './computeRefusal.js';

function stageOf(text: string) {
  const lines = `#version 450\n${text}`
    .split('\n')
    .map((line, index) => ({ text: line, file: 'program.glsl', line: index + 1 }));
  return parseTemplateStage('compute', preprocess(lines));
}

const programOf = (text: string) => computeProgram('program.glsl', stageOf(text));

function compiled(text: string) {
  const { program, refusal } = compileComputeStage({ path: 'program.glsl', text: `#version 450\n${text}` });
  if (!program) throw new Error(refusal.message);
  return program;
}

describe('computeProgram', () => {
  it('reads the workgroup size, which is 1 on an axis the layout leaves out', () => {
    const program = programOf('layout(local_size_x = 8, local_size_z = 2) in;\nvoid main() {}');
    expect(program.workgroup.map(({ size }) => size)).toEqual([8, 1, 2]);
  });

  it('reads a workgroup of no layout as one invocation', () => {
    expect(programOf('void main() {}').workgroup).toEqual([
      { size: 1, id: undefined },
      { size: 1, id: undefined },
      { size: 1, id: undefined },
    ]);
  });

  it('reads the specialisation id of an axis', () => {
    const program = programOf('layout(local_size_x_id = 4) in;\nvoid main() {}');
    expect(program.workgroup[0].id).toBe(4);
  });

  it('refuses a local size of 0', () => {
    expect(() => programOf('layout(local_size_x = 0) in;\nvoid main() {}')).toThrow(ComputeRefusal);
  });

  it('describes a storage buffer by its set, binding, access and least bytes', () => {
    const program =
      programOf(`layout(set = 1, binding = 2, std430) readonly buffer B { uint count; uint data[]; } b;
void main() {}`);
    expect(program.resources).toMatchObject([
      { kind: 'storage buffer', set: 1, binding: 2, name: 'b', access: 'read', minimumBytes: 4 },
    ]);
  });

  it('gives declarations at one binding one slot', () => {
    const program = programOf(`layout(set = 0, binding = 0, std430) buffer A { uint a; } a;
layout(set = 0, binding = 0, std430) buffer B { uint b; } b;
void main() {}`);
    expect(program.slots).toEqual([{ set: 0, binding: 0 }]);
    expect(program.resources.map(({ slot }) => slot)).toEqual([0, 0]);
  });

  it('pads a push constant block to 16 bytes', () => {
    const program = programOf('layout(push_constant, std430) uniform P { float a; } p;\nvoid main() {}');
    expect(program.pushConstant?.bytes).toBe(16);
  });

  it('has no push constant for a program without a block', () => {
    expect(programOf('void main() {}').pushConstant).toBeUndefined();
  });

  it('reads a specialisation constant with its id and folded default', () => {
    const program = programOf('layout(constant_id = 7) const uint N = 2u + 3u;\nvoid main() {}');
    expect(program.specializationConstants).toEqual([{ id: 7, name: 'N', type: 'uint', defaultValue: 5 }]);
  });

  it('refuses a specialisation constant with no constant default', () => {
    const text = 'uint M = 1u;\nlayout(constant_id = 7) const uint N = M;\nvoid main() {}';
    expect(() => programOf(text)).toThrow('expected a constant value for specialization constant N');
  });

  it('refuses a writable image with no format', () => {
    expect(() => programOf('layout(binding = 0) uniform image2D picture;\nvoid main() {}')).toThrow(
      'image variables not declared'
    );
  });

  it('takes a writeonly image with no format', () => {
    const program = programOf('layout(binding = 0) writeonly uniform image2D picture;\nvoid main() {}');
    expect(program.resources[0]).toMatchObject({ kind: 'image', access: 'write' });
    expect(program.resources[0]!.format).toBeUndefined();
  });

  it('refuses a derivative, which a compute stage lacks', () => {
    expect(() => programOf('void main() { float d = dFdx(1.0); }')).toThrow(
      'GL_NV_compute_shader_derivatives'
    );
  });

  it("refuses a derivative in a global's initialiser", () => {
    expect(() => programOf('float d = dFdx(1.0);\nvoid main() {}')).toThrow(
      'GL_NV_compute_shader_derivatives'
    );
  });

  it('refuses an array of samplers', () => {
    expect(() => programOf('layout(binding = 0) uniform sampler s[2];\nvoid main() {}')).toThrow(
      'expected one sampler, found an array of them'
    );
  });
});

describe('structsOf', () => {
  const stage = stageOf(`struct Light { vec3 color; };
layout(std430) buffer Lights { Light all[]; } lights;
void main() {}`);

  it('finds a struct by its name', () => {
    expect(structsOf(stage)('Light')?.members.map(({ name }) => name)).toEqual(['color']);
  });

  it('finds an interface block by its block name', () => {
    expect(structsOf(stage)('Lights')?.members.map(({ name }) => name)).toEqual(['all']);
  });

  it('finds nothing for a name no declaration gives', () => {
    expect(structsOf(stage)('Missing')).toBeUndefined();
  });
});

describe('specializationValuesOf', () => {
  it('maps each id to its value', () => {
    expect(
      specializationValuesOf([
        { id: 1, value: 5 },
        { id: 2, value: true },
      ])
    ).toEqual(
      new Map<number, number | boolean>([
        [1, 5],
        [2, true],
      ])
    );
  });

  it('takes the last of two values for one id', () => {
    const values = specializationValuesOf([
      { id: 1, value: 5 },
      { id: 1, value: 6 },
    ]);
    expect(values.get(1)).toBe(6);
  });

  it('maps nothing for no values', () => {
    expect(specializationValuesOf().size).toBe(0);
  });
});

describe('specialisedWorkgroupSize', () => {
  const program = programOf('layout(local_size_x = 4, local_size_y_id = 1) in;\nvoid main() {}');

  it('keeps the layout size where an axis has no id', () => {
    expect(specialisedWorkgroupSize(program, () => 99)[0]).toBe(4);
  });

  it('keeps the layout size where the id has no value', () => {
    expect(specialisedWorkgroupSize(program, () => undefined)).toEqual([4, 1, 1]);
  });

  it('takes the value of the id where it has one', () => {
    expect(specialisedWorkgroupSize(program, (id) => (id === 1 ? 16 : undefined))).toEqual([4, 16, 1]);
  });

  it('wraps a negative int to the large uint a device refuses', () => {
    expect(specialisedWorkgroupSize(program, () => -1)[1]).toBe(2 ** 32 - 1);
  });
});

describe('workgroupSizeOf', () => {
  const program = programOf('layout(local_size_x_id = 0, local_size_y = 3) in;\nvoid main() {}');

  it('takes the specialised value a dispatch gives', () => {
    expect(workgroupSizeOf(program, { specialization: [{ id: 0, value: 8 }] })).toEqual([8, 3, 1]);
  });

  it('takes the layout size for a dispatch with no specialisation', () => {
    expect(workgroupSizeOf(program, {})).toEqual([1, 3, 1]);
  });
});

describe('declaredDispatch', () => {
  const program = compiled(`layout(local_size_x_id = 0) in;
layout(set = 0, binding = 1, std430) buffer B { uint v; } b;
void main() {}`);
  const buffer = new ArrayBuffer(4);

  it('keeps the first binding at a slot and drops one at no slot', () => {
    const dispatch = declaredDispatch(program, {
      groups: [1, 1, 1],
      bindings: [
        { set: 0, binding: 1, buffer },
        { set: 0, binding: 1, buffer: new ArrayBuffer(8) },
        { set: 5, binding: 5, buffer: new ArrayBuffer(8) },
      ],
    });
    expect(dispatch.bindings).toEqual([{ set: 0, binding: 1, buffer }]);
  });

  it('drops a specialisation id the program does not declare', () => {
    const dispatch = declaredDispatch(program, {
      groups: [1, 1, 1],
      bindings: [],
      specialization: [
        { id: 0, value: 2 },
        { id: 42, value: 1 },
      ],
    });
    expect(dispatch.specialization).toEqual([{ id: 0, value: 2 }]);
  });

  it('keeps the first value of a declared id, which Godot checks, before the last, which the run takes', () => {
    const dispatch = declaredDispatch(program, {
      groups: [1, 1, 1],
      bindings: [],
      specialization: [
        { id: 0, value: 2 },
        { id: 0, value: 4 },
        { id: 0, value: 3 },
      ],
    });
    expect(dispatch.specialization).toEqual([
      { id: 0, value: 2 },
      { id: 0, value: 3 },
    ]);
  });

  it('reads no value of an entry it drops', () => {
    const unread = {
      id: 42,
      get value(): number {
        throw new Error('read a dropped entry');
      },
    };
    const middle = {
      id: 0,
      get value(): number {
        throw new Error('read a dropped entry');
      },
    };
    const dispatch = declaredDispatch(program, {
      groups: [1, 1, 1],
      bindings: [],
      specialization: [{ id: 0, value: 2 }, unread, middle, { id: 0, value: 3 }],
    });
    expect(dispatch.specialization).toEqual([
      { id: 0, value: 2 },
      { id: 0, value: 3 },
    ]);
  });

  it('keeps only the id and value of an entry it keeps', () => {
    const entry = { id: 0, value: 2, stray: new ArrayBuffer(8) };
    const dispatch = declaredDispatch(program, { groups: [1, 1, 1], bindings: [], specialization: [entry] });
    expect(Object.keys(dispatch.specialization![0]!)).toEqual(['id', 'value']);
  });

  it('keeps one value for an id given once', () => {
    const dispatch = declaredDispatch(program, {
      groups: [1, 1, 1],
      bindings: [],
      specialization: [{ id: 0, value: 2 }],
    });
    expect(dispatch.specialization).toEqual([{ id: 0, value: 2 }]);
  });

  it('drops the image a buffer binding also carries', () => {
    const image = { format: 'DATA_FORMAT_R32_SFLOAT', width: 1, height: 1, bytes: new ArrayBuffer(4) };
    const dispatch = declaredDispatch(program, {
      groups: [1, 1, 1],
      bindings: [{ set: 0, binding: 1, buffer, image }],
    });
    expect(dispatch.bindings).toEqual([{ set: 0, binding: 1, buffer }]);
  });

  it('adds no specialisation to a dispatch that gives none', () => {
    expect(declaredDispatch(program, { groups: [1, 1, 1], bindings: [] }).specialization).toBeUndefined();
  });
});
