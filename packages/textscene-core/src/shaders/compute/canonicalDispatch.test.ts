import { describe, expect, it } from 'vitest';
import {
  canonicalBinding,
  canonicalDispatch,
  isObject,
  specializationOf,
  type Payload,
} from './canonicalDispatch.js';
import { compileComputeStage } from './compileCompute.js';
import { declaredDispatch } from './computeProgram.js';
import type { ComputeDispatch } from './dispatchTypes.js';

const image = { width: 1, height: 1, format: 'DATA_FORMAT_R32_SFLOAT', bytes: new ArrayBuffer(4) };

/** `value` with a field no compute type declares, as a caller's object may carry. */
const withStray = <T extends object>(value: T): T => ({ ...value, stray: new ArrayBuffer(8) });

describe('canonicalDispatch', () => {
  it('drops a field the dispatch type does not declare', () => {
    const dispatch = withStray<ComputeDispatch>({ groups: [1, 1, 1], bindings: [] });
    expect(canonicalDispatch(dispatch)).toEqual({ groups: [1, 1, 1], bindings: [] });
  });

  it('drops a field the trace target does not declare', () => {
    const trace = withStray({ group: [0, 0, 0] as const, lane: 0 });
    const dispatch = { groups: [1, 1, 1] as const, bindings: [], trace };
    expect(canonicalDispatch(dispatch).trace).toEqual({ group: [0, 0, 0], lane: 0 });
  });

  it('drops a field the group counts or the traced group carry beside their three counts', () => {
    const group = Object.assign([0, 0, 0] as const, { stray: new ArrayBuffer(8) });
    const dispatch = { groups: group, bindings: [], trace: { group, lane: 0 } };
    const canonical = canonicalDispatch(dispatch);
    expect([Object.keys(canonical.groups), Object.keys(canonical.trace!.group)]).toEqual([
      ['0', '1', '2'],
      ['0', '1', '2'],
    ]);
  });

  it('leaves group counts of another length for the check to refuse, without copying them', () => {
    const groups = new Array(10_000_000) as unknown as readonly [number, number, number];
    expect(canonicalDispatch({ groups, bindings: [] }).groups).toBe(groups);
  });

  it('leaves the bindings for declaredDispatch to trim', () => {
    const bindings = [withStray({ set: 0, binding: 0, buffer: new ArrayBuffer(4) })];
    expect(canonicalDispatch({ groups: [1, 1, 1], bindings }).bindings).toBe(bindings);
  });
});

const ALL_PAYLOADS = new Set<Payload>(['buffer', 'image', 'images', 'sampler']);

describe('specializationOf', () => {
  it('drops a field a specialization entry does not declare', () => {
    expect(Object.keys(specializationOf(withStray({ id: 0, value: 256 })))).toEqual(['id', 'value']);
  });
});

describe('canonicalBinding', () => {
  it('drops a field a binding does not declare', () => {
    const buffer = new ArrayBuffer(4);
    const binding = withStray({ set: 0, binding: 0, buffer });
    expect(canonicalBinding(binding, ALL_PAYLOADS, undefined)).toEqual({ set: 0, binding: 0, buffer });
  });

  it('drops a payload its slot does not read', () => {
    const buffer = new ArrayBuffer(4);
    const binding = { set: 0, binding: 0, buffer, image };
    expect(canonicalBinding(binding, new Set(['buffer']), undefined)).toEqual({ set: 0, binding: 0, buffer });
  });

  it('drops a field an image or its sampler does not declare', () => {
    const sampler = withStray({ filter: 'linear' as const, repeat: 'clamp' as const });
    const binding = { set: 0, binding: 0, images: [withStray({ ...image, sampler })] };
    expect(canonicalBinding(binding, ALL_PAYLOADS, 1).images).toEqual([
      { ...image, sampler: { filter: 'linear', repeat: 'clamp' } },
    ]);
  });

  it('leaves an image array of the wrong count as given, for the dispatch check to refuse', () => {
    const images = [image, image];
    expect(canonicalBinding({ set: 0, binding: 0, images }, ALL_PAYLOADS, 1).images).toBe(images);
  });

  it('keeps the settings of a sampler binding', () => {
    const sampler = withStray({ filter: 'nearest' as const, repeat: 'repeat' as const });
    expect(canonicalBinding({ set: 0, binding: 1, sampler }, ALL_PAYLOADS, undefined)).toEqual({
      set: 0,
      binding: 1,
      sampler: { filter: 'nearest', repeat: 'repeat' },
    });
  });
});

describe('a dispatch a program declares', () => {
  it('carries no field a binding does not declare to the run', () => {
    const { program } = compileComputeStage({
      path: 'stray.glsl',
      text: `#version 450
layout(local_size_x = 1) in;
layout(set = 0, binding = 0, std430) buffer Data { float value; } data;
void main() { data.value = 1.0; }
`,
    });
    const buffer = new ArrayBuffer(4);
    const dispatch = { groups: [1, 1, 1] as const, bindings: [withStray({ set: 0, binding: 0, buffer })] };
    expect(declaredDispatch(program!, dispatch).bindings).toEqual([{ set: 0, binding: 0, buffer }]);
  });
});

describe('isObject', () => {
  it.each([
    [{}, true],
    [[], true],
    [null, false],
    [7, false],
    ['text', false],
  ])('answers %j with %s', (value, expected) => {
    expect(isObject(value)).toBe(expected);
  });
});
