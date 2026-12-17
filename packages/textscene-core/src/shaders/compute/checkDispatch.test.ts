import { describe, expect, it, vi } from 'vitest';
import { checkedDispatch, checkSpecialisedBindings, ComputeDispatchError } from './checkDispatch.js';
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

describe('checkedDispatch', () => {
  it('gives the dispatch with only the fields the program declares', () => {
    const given = { ...dispatchOf(), stray: new ArrayBuffer(8) } as ComputeDispatch;
    expect(checkedDispatch(programOf(), given)).not.toHaveProperty('stray');
  });

  it('refuses a dispatch the program cannot run', () => {
    expect(() => checkedDispatch(programOf(), dispatchOf({ bindings: [] }))).toThrow(ComputeDispatchError);
  });
});

describe('checkedDispatch', () => {
  it('takes a dispatch that binds what the program declares', () => {
    expect(() => checkedDispatch(programOf(), dispatchOf())).not.toThrow();
  });

  it.each([
    [[0, 1, 1], 'expected 1 or more X groups, found 0'],
    [[1, -2, 1], 'expected 1 or more Y groups, found -2'],
    [[1, 1, 1.5], 'expected 1 or more Z groups, found 1.5'],
    [[65_536, 1, 1], 'expected at most 65535 X groups, found 65536'],
  ] as const)('refuses the groups %j', (groups, problem) => {
    expect(() => checkedDispatch(programOf(), dispatchOf({ groups }))).toThrow(problem);
  });

  it('takes the most groups an axis may hold', () => {
    expect(() => checkedDispatch(programOf(), dispatchOf({ groups: [65_535, 1, 1] }))).not.toThrow();
  });

  it('refuses a dispatch that binds nothing for a declared buffer', () => {
    expect(() => checkedDispatch(programOf(), dispatchOf({ bindings: [] }))).toThrow(
      'set 0, binding 0 (result): no storage buffer bound'
    );
  });

  it('refuses a buffer smaller than the block needs', () => {
    const bindings = [{ set: 0, binding: 0, buffer: new ArrayBuffer(BUFFER_BYTES - 4) }];
    expect(() => checkedDispatch(programOf(), dispatchOf({ bindings }))).toThrow(
      'set 0, binding 0 (result): expected at least 16 bytes, found 12'
    );
  });

  it('refuses an image where the program declares a buffer', () => {
    const image = { width: 1, height: 1, format: 'DATA_FORMAT_R8_UNORM', bytes: new ArrayBuffer(1) };
    expect(() =>
      checkedDispatch(programOf(), dispatchOf({ bindings: [{ set: 0, binding: 0, image }] }))
    ).toThrow('expected a buffer, found an image');
  });

  it('lists every problem it finds in one error', () => {
    const thrown = (() => {
      try {
        checkedDispatch(programOf(), dispatchOf({ groups: [0, 1, 1], bindings: [] }));
      } catch (error) {
        return error as ComputeDispatchError;
      }
    })();
    expect(thrown?.problems).toHaveLength(2);
  });

  it('refuses a specialisation value of the wrong type', () => {
    const text = TEXT.replace('void main', 'layout(constant_id = 3) const bool FLAG = true;\nvoid main');
    const specialization = [{ id: 3, value: 1.5 }];
    expect(() => checkedDispatch(programOf(text), dispatchOf({ specialization }))).toThrow(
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

describe('checkedDispatch on sampler settings', () => {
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
    expect(() => checkedDispatch(program(), dispatchWith(sampler))).toThrow(
      'set 0, binding 0 (nearest): expected a filter of nearest or linear, found ArrayBuffer'
    );
  });

  it('refuses a repeat that is not clamp, repeat or mirror', () => {
    expect(() => checkedDispatch(program(), dispatchWith({ filter: 'linear', repeat: 'wrap' }))).toThrow(
      'set 0, binding 0 (nearest): expected a repeat of clamp, repeat or mirror, found wrap'
    );
  });

  it('refuses the settings an image carries for its own reads', () => {
    const valid = { filter: 'linear', repeat: 'clamp' };
    expect(() =>
      checkedDispatch(program(), dispatchWith(valid, { filter: 'cubic', repeat: 'clamp' }))
    ).toThrow('set 0, binding 1 (colours): expected a filter of nearest or linear, found cubic');
  });
});

describe('checkedDispatch on what a worker copies', () => {
  const lookAlike = (byteLength: number) =>
    ({ byteLength, stray: new ArrayBuffer(8) }) as unknown as ArrayBuffer;
  const image = { width: 1, height: 1, format: 'DATA_FORMAT_R32_SFLOAT', bytes: new ArrayBuffer(4) };
  const imageProgram = () =>
    programOf(`#version 450
layout(local_size_x = 1) in;
layout(set = 0, binding = 0) uniform texture2D colours;
void main() {}
`);

  it('refuses a buffer that is not an ArrayBuffer', () => {
    const dispatch = dispatchOf({ bindings: [{ set: 0, binding: 0, buffer: lookAlike(BUFFER_BYTES) }] });
    expect(() => checkedDispatch(programOf(), dispatch)).toThrow('expected an ArrayBuffer, found Object');
  });

  it('refuses texels that are not an ArrayBuffer', () => {
    const bindings = [{ set: 0, binding: 0, image: { ...image, bytes: lookAlike(4) } }];
    expect(() => checkedDispatch(imageProgram(), { groups: [1, 1, 1], bindings })).toThrow(
      'set 0, binding 0 (colours): expected texels in an ArrayBuffer, found Object'
    );
  });

  it('refuses a push constant that is not an ArrayBuffer', () => {
    expect(() => checkedDispatch(programOf(), dispatchOf({ pushConstant: lookAlike(0) }))).toThrow(
      'expected a push constant in an ArrayBuffer, found Object'
    );
  });

  it('refuses a traced group that is not three whole counts', () => {
    const group = [0, 0, new ArrayBuffer(8)] as unknown as [number, number, number];
    expect(() => checkedDispatch(programOf(), dispatchOf({ trace: { group, lane: 0 } }))).toThrow(
      'expected a traced group of 3 whole numbers, found Array of 3 elements'
    );
  });

  it('refuses a traced lane that is not a whole number', () => {
    const lane = new ArrayBuffer(8) as unknown as number;
    expect(() => checkedDispatch(programOf(), dispatchOf({ trace: { group: [0, 0, 0], lane } }))).toThrow(
      'expected a traced lane of a whole number, found ArrayBuffer'
    );
  });

  it('refuses a specialisation value that is neither a number nor a boolean, first or later', () => {
    const text = TEXT.replace('void main', 'layout(constant_id = 3) const float SCALE = 1.0;\nvoid main');
    const stray = { extra: new ArrayBuffer(8) } as unknown as number;
    for (const specialization of [
      [{ id: 3, value: stray }],
      [
        { id: 3, value: 2 },
        { id: 3, value: stray },
      ],
    ])
      expect(() => checkedDispatch(programOf(text), dispatchOf({ specialization }))).toThrow(
        'specialisation constant 3: expected a number or a boolean, found Object'
      );
  });
});

describe('a refusal message', () => {
  /** Large enough that a message which prints it is plainly too long. */
  const huge = new Uint8Array(2 ** 20);
  const hugeText = 'x'.repeat(2 ** 20);
  const image = { width: 1, height: 1, format: 'DATA_FORMAT_R32_SFLOAT', bytes: new ArrayBuffer(4) };
  const IMAGE_TEXT = `#version 450
layout(local_size_x = 1) in;
layout(set = 0, binding = 0) uniform texture2D colours;
layout(set = 0, binding = 1) uniform sampler nearest;
layout(constant_id = 3) const float SCALE = 1.0;
void main() {}
`;
  const imageDispatch = (overrides: object = {}, imageOverrides: object = {}, sampler: object = {}) =>
    ({
      groups: [1, 1, 1],
      bindings: [
        { set: 0, binding: 0, image: { ...image, ...imageOverrides } },
        { set: 0, binding: 1, sampler: { filter: 'linear', repeat: 'clamp', ...sampler } },
      ],
      ...overrides,
    }) as unknown as ComputeDispatch;

  it.each([
    ['a buffer', programOf, () => dispatchOf({ bindings: [{ set: 0, binding: 0, buffer: huge as never }] })],
    ['texels', () => programOf(IMAGE_TEXT), () => imageDispatch({}, { bytes: huge })],
    ['an image format', () => programOf(IMAGE_TEXT), () => imageDispatch({}, { format: hugeText })],
    ['an image width', () => programOf(IMAGE_TEXT), () => imageDispatch({}, { width: hugeText })],
    ['an image sample count', () => programOf(IMAGE_TEXT), () => imageDispatch({}, { samples: huge })],
    ['a filter', () => programOf(IMAGE_TEXT), () => imageDispatch({}, {}, { filter: hugeText })],
    ['a repeat', () => programOf(IMAGE_TEXT), () => imageDispatch({}, {}, { repeat: huge })],
    ['a group count', programOf, () => dispatchOf({ groups: [hugeText, 1, 1] as never })],
    ['a step limit', programOf, () => dispatchOf({ stepLimit: hugeText as never })],
    ['a push constant', programOf, () => dispatchOf({ pushConstant: huge as never })],
    ['a traced group', programOf, () => dispatchOf({ trace: { group: [0, 0, hugeText] as never, lane: 0 } })],
    ['a traced lane', programOf, () => dispatchOf({ trace: { group: [0, 0, 0], lane: huge as never } })],
    [
      'a specialisation value',
      () => programOf(IMAGE_TEXT),
      () => imageDispatch({ specialization: [{ id: 3, value: hugeText }] }),
    ],
  ])('names %s a caller gives by its kind and length, not its contents', (_, program, dispatch) => {
    let message = '';
    try {
      checkedDispatch(program(), dispatch());
    } catch (error) {
      message = (error as Error).message;
    }
    expect(message).toContain('expected');
    expect(message.length).toBeLessThan(1000);
  });
});

describe('a dispatch of the wrong shape', () => {
  const ARRAY_TEXT = `#version 450
layout(local_size_x = 1) in;
layout(set = 0, binding = 0) uniform sampler2D colours[2];
layout(set = 0, binding = 1) uniform sampler nearest;
layout(set = 0, binding = 2) uniform texture2D single;
void main() {}
`;
  const image = { width: 1, height: 1, format: 'DATA_FORMAT_R32_SFLOAT', bytes: new ArrayBuffer(4) };
  const bindings = (overrides: Record<number, object>) =>
    [
      { set: 0, binding: 0, images: [image, image] },
      { set: 0, binding: 1, sampler: { filter: 'linear', repeat: 'clamp' } },
      { set: 0, binding: 2, image },
    ].map((binding, index) => ({ ...binding, ...overrides[index] }));

  it.each([
    ['an image array element that is not an image', { bindings: bindings({ 0: { images: [null, image] } }) }],
    ['an image array of the wrong count', { bindings: bindings({ 0: { images: [null] } }) }],
    ['sampler settings that are not an object', { bindings: bindings({ 1: { sampler: 7 } }) }],
    ['an image that is not an object', { bindings: bindings({ 2: { image: 'texels' } }) }],
    ['a binding that is not an object', { bindings: [...bindings({}), null] }],
    ['bindings that are not an array', { bindings: 'none' }],
    ['groups that are not an array', { bindings: bindings({}), groups: 'many' }],
  ])('refuses %s as a dispatch error', (_, overrides) => {
    const dispatch = { groups: [1, 1, 1], ...overrides } as unknown as ComputeDispatch;
    expect(() => checkedDispatch(programOf(ARRAY_TEXT), dispatch)).toThrow(ComputeDispatchError);
  });

  it('checks the count of an image array before it counts the bytes of its elements', () => {
    const counted = vi.fn(() => new ArrayBuffer(4));
    const element = Object.defineProperty({ ...image }, 'bytes', { get: counted });
    const dispatch = {
      groups: [1, 1, 1],
      bindings: bindings({ 0: { images: new Array(1000).fill(element) } }),
    };
    expect(() => checkedDispatch(programOf(ARRAY_TEXT), dispatch as unknown as ComputeDispatch)).toThrow(
      'expected 2 images, found 1000'
    );
    expect(counted).not.toHaveBeenCalled();
  });
});
