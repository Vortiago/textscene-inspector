import { describe, expect, it } from 'vitest';
import { compileComputeStage } from './compileCompute.js';
import { checkedDispatch, ComputeDispatchError } from './checkDispatch.js';

const stageOf = (layout: string) => `#version 450
layout(${layout}) in;
layout(set = 0, binding = 0, std430) buffer Results { uint values[]; } result;
void main() { result.values[0] = 1u; }
`;

const refusalOf = (layout: string) =>
  compileComputeStage({ path: 'size.glsl', text: stageOf(layout) }).refusal;

function programOf(layout: string) {
  const { program, refusal } = compileComputeStage({ path: 'size.glsl', text: stageOf(layout) });
  if (!program) throw new Error(refusal.message);
  return program;
}

const dispatchOf = (value?: number) => ({
  groups: [1, 1, 1] as const,
  bindings: [{ set: 0, binding: 0, buffer: new ArrayBuffer(16) }],
  ...(value === undefined ? {} : { specialization: [{ id: 0, value }] }),
});

describe('the local size of a compute stage', () => {
  it.each([
    ['local_size_x = 0', "'local_size_x' : must be at least 1"],
    ['local_size_y = 0', "'local_size_y' : must be at least 1"],
    ['local_size_x = 1025', "'local_size' : too large; see gl_MaxComputeWorkGroupSize"],
    ['local_size_y = 1025', "'local_size' : too large; see gl_MaxComputeWorkGroupSize"],
    ['local_size_z = 65', "'local_size' : too large; see gl_MaxComputeWorkGroupSize"],
  ])('refuses %s as glslang does', (layout, message) => {
    expect(refusalOf(layout)).toMatchObject({ kind: 'compile error', message });
  });

  it('takes the largest size on each axis', () => {
    expect(refusalOf('local_size_x = 1024')).toBeUndefined();
    expect(refusalOf('local_size_y = 1024')).toBeUndefined();
    expect(refusalOf('local_size_z = 64')).toBeUndefined();
  });
});

describe('the workgroup size a dispatch gives', () => {
  const specialised = programOf('local_size_x_id = 0');

  it('refuses a specialised size of 0', () => {
    expect(() => checkedDispatch(specialised, dispatchOf(0))).toThrow(ComputeDispatchError);
  });

  it('refuses a specialised size past the device limit', () => {
    expect(() => checkedDispatch(specialised, dispatchOf(1025))).toThrow('expected at most 1024');
  });

  it('refuses a specialised size that a negative int wraps to a large uint', () => {
    expect(() => checkedDispatch(specialised, dispatchOf(-1))).toThrow(ComputeDispatchError);
  });

  it('refuses a workgroup of more invocations than the device runs', () => {
    expect(() => checkedDispatch(programOf('local_size_x = 64, local_size_y = 32'), dispatchOf())).toThrow(
      'expected at most 1024 invocations in a workgroup, found 2048'
    );
  });

  it('takes a workgroup of the most invocations', () => {
    expect(() =>
      checkedDispatch(programOf('local_size_x = 32, local_size_y = 32'), dispatchOf())
    ).not.toThrow();
    expect(() => checkedDispatch(specialised, dispatchOf(1024))).not.toThrow();
  });
});
