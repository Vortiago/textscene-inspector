import { describe, expect, it } from 'vitest';
import { checkDispatch, checkSpecialisedBindings, ComputeDispatchError } from './checkDispatch.js';
import { compileComputeStage } from './compileCompute.js';
import type { ComputeDispatch } from './dispatchTypes.js';

const BUFFER_BYTES = 16;

const TEXT = `#version 450
layout(local_size_x = 1) in;
layout(set = 0, binding = 0, std430) buffer Results { uint values[4]; } result;
void main() { result.values[0] = 1u; }
`;

function programOf(text = TEXT) {
  const { program, refusal } = compileComputeStage({ path: 'check.glsl', text });
  if (!program) throw new Error(refusal.message);
  return program;
}

const dispatchOf = (overrides: Partial<ComputeDispatch> = {}): ComputeDispatch => ({
  groups: [1, 1, 1],
  bindings: [{ set: 0, binding: 0, buffer: new ArrayBuffer(BUFFER_BYTES) }],
  ...overrides,
});

describe('ComputeDispatchError', () => {
  it('names every problem in its message and keeps them as a list', () => {
    const error = new ComputeDispatchError(['first', 'second']);
    expect(error).toBeInstanceOf(Error);
    expect(error.name).toBe('ComputeDispatchError');
    expect(error.problems).toEqual(['first', 'second']);
    expect(error.message).toBe('expected a dispatch the program can run, found: first; second');
  });
});

describe('checkDispatch', () => {
  it('takes a dispatch that binds what the program declares', () => {
    expect(() => checkDispatch(programOf(), dispatchOf())).not.toThrow();
  });

  it.each([
    [[0, 1, 1], 'expected 1 or more X groups, found 0'],
    [[1, -2, 1], 'expected 1 or more Y groups, found -2'],
    [[1, 1, 1.5], 'expected 1 or more Z groups, found 1.5'],
    [[65_536, 1, 1], 'expected at most 65535 X groups, found 65536'],
  ] as const)('refuses the groups %j', (groups, problem) => {
    expect(() => checkDispatch(programOf(), dispatchOf({ groups }))).toThrow(problem);
  });

  it('takes the most groups an axis may hold', () => {
    expect(() => checkDispatch(programOf(), dispatchOf({ groups: [65_535, 1, 1] }))).not.toThrow();
  });

  it('refuses a dispatch that binds nothing for a declared buffer', () => {
    expect(() => checkDispatch(programOf(), dispatchOf({ bindings: [] }))).toThrow(
      'set 0, binding 0 (result): no storage buffer bound'
    );
  });

  it('refuses a buffer smaller than the block needs', () => {
    const bindings = [{ set: 0, binding: 0, buffer: new ArrayBuffer(BUFFER_BYTES - 4) }];
    expect(() => checkDispatch(programOf(), dispatchOf({ bindings }))).toThrow(
      'set 0, binding 0 (result): expected at least 16 bytes, found 12'
    );
  });

  it('refuses an image where the program declares a buffer', () => {
    const image = { width: 1, height: 1, format: 'DATA_FORMAT_R8_UNORM', bytes: new ArrayBuffer(1) };
    expect(() =>
      checkDispatch(programOf(), dispatchOf({ bindings: [{ set: 0, binding: 0, image }] }))
    ).toThrow('expected a buffer, found an image');
  });

  it('lists every problem it finds in one error', () => {
    const thrown = (() => {
      try {
        checkDispatch(programOf(), dispatchOf({ groups: [0, 1, 1], bindings: [] }));
      } catch (error) {
        return error as ComputeDispatchError;
      }
    })();
    expect(thrown?.problems).toHaveLength(2);
  });

  it('refuses a specialisation value of the wrong type', () => {
    const text = TEXT.replace('void main', 'layout(constant_id = 3) const bool FLAG = true;\nvoid main');
    const specialization = [{ id: 3, value: 1.5 }];
    expect(() => checkDispatch(programOf(text), dispatchOf({ specialization }))).toThrow(
      'Specialization constant provided for id (3) is of the wrong type.'
    );
  });
});

describe('checkSpecialisedBindings', () => {
  it('takes bindings that meet the resources', () => {
    const program = programOf();
    expect(() =>
      checkSpecialisedBindings(program.resources, [{ set: 0, binding: 0, buffer: new ArrayBuffer(16) }])
    ).not.toThrow();
  });

  it('refuses a slot with nothing bound', () => {
    expect(() => checkSpecialisedBindings(programOf().resources, [undefined])).toThrow(ComputeDispatchError);
  });

  it('refuses a buffer shorter than the layout needs', () => {
    const bound = [{ set: 0, binding: 0, buffer: new ArrayBuffer(4) }];
    expect(() => checkSpecialisedBindings(programOf().resources, bound)).toThrow(
      'expected at least 16 bytes, found 4'
    );
  });

  it('takes no resources', () => {
    expect(() => checkSpecialisedBindings([], [])).not.toThrow();
  });
});

describe('checkDispatch on sampler settings', () => {
  const program = () =>
    programOf(`#version 450
layout(local_size_x = 1) in;
layout(set = 0, binding = 0) uniform sampler nearest;
layout(set = 0, binding = 1) uniform texture2D colours;
void main() {}
`);
  const image = { width: 1, height: 1, format: 'DATA_FORMAT_R32_SFLOAT', bytes: new ArrayBuffer(4) };
  const dispatchWith = (sampler: object, imageSampler?: object) =>
    ({
      groups: [1, 1, 1],
      bindings: [
        { set: 0, binding: 0, sampler },
        { set: 0, binding: 1, image: { ...image, ...(imageSampler && { sampler: imageSampler }) } },
      ],
    }) as ComputeDispatch;

  it('refuses a filter that is not nearest or linear', () => {
    const sampler = { filter: new ArrayBuffer(8), repeat: 'clamp' };
    expect(() => checkDispatch(program(), dispatchWith(sampler))).toThrow(
      'set 0, binding 0 (nearest): expected a filter of nearest or linear, found [object ArrayBuffer]'
    );
  });

  it('refuses a repeat that is not clamp, repeat or mirror', () => {
    expect(() => checkDispatch(program(), dispatchWith({ filter: 'linear', repeat: 'wrap' }))).toThrow(
      'set 0, binding 0 (nearest): expected a repeat of clamp, repeat or mirror, found wrap'
    );
  });

  it('refuses the settings an image carries for its own reads', () => {
    const valid = { filter: 'linear', repeat: 'clamp' };
    expect(() => checkDispatch(program(), dispatchWith(valid, { filter: 'cubic', repeat: 'clamp' }))).toThrow(
      'set 0, binding 1 (colours): expected a filter of nearest or linear, found cubic'
    );
  });
});
