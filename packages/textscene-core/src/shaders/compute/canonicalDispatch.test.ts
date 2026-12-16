import { describe, expect, it } from 'vitest';
import { canonicalDispatch } from './canonicalDispatch.js';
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

  it('drops a field a binding does not declare', () => {
    const buffer = new ArrayBuffer(4);
    const dispatch = { groups: [1, 1, 1] as const, bindings: [withStray({ set: 0, binding: 0, buffer })] };
    expect(canonicalDispatch(dispatch).bindings).toEqual([{ set: 0, binding: 0, buffer }]);
  });

  it('drops a field an image or its sampler does not declare', () => {
    const sampler = withStray({ filter: 'linear' as const, repeat: 'clamp' as const });
    const dispatch = {
      groups: [1, 1, 1] as const,
      bindings: [{ set: 0, binding: 0, images: [withStray({ ...image, sampler })] }],
    };
    expect(canonicalDispatch(dispatch).bindings[0]!.images).toEqual([
      { ...image, sampler: { filter: 'linear', repeat: 'clamp' } },
    ]);
  });

  it('keeps the settings of a sampler binding', () => {
    const sampler = withStray({ filter: 'nearest' as const, repeat: 'repeat' as const });
    const dispatch = { groups: [1, 1, 1] as const, bindings: [{ set: 0, binding: 1, sampler }] };
    expect(canonicalDispatch(dispatch).bindings[0]).toEqual({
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
