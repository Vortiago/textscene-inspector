import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { areReplayable, bindGroups, type UniformGroup } from './passUniformGroups';

/** A group as three's `prepareUniformsGroup` leaves it, holding one uniform. */
function placedGroup(value: unknown): UniformGroup {
  const uniform = { value, __offset: 0, __data: new Float32Array(4) };
  return { name: 'render', uniforms: [uniform], __size: 16, addEventListener: () => undefined };
}

function blockRenderer() {
  const calls: string[] = [];
  const context = {
    canvas: { addEventListener: () => undefined },
    UNIFORM_BUFFER: 35345,
    DYNAMIC_DRAW: 35048,
    createBuffer: () => ({ name: 'own' }),
    bindBuffer: () => undefined,
    bufferData: () => calls.push('allocate'),
    bufferSubData: (_target: number, offset: number, data: Float32Array) =>
      calls.push(`write ${offset} ${Array.from(data.slice(0, 2))}`),
  };
  const state = {
    updateUBOMapping: () => calls.push('map'),
    uniformBlockBinding: (_group: unknown, _program: unknown, buffer: { name: string }) =>
      calls.push(`bind ${buffer.name}`),
  };
  const renderer = { state } as unknown as THREE.WebGLRenderer;
  return { renderer, gl: context as unknown as WebGL2RenderingContext, calls };
}

describe('areReplayable', () => {
  it('takes a group three placed, of single values', () => {
    expect(areReplayable([placedGroup(new THREE.Vector2(1, 2)), placedGroup(3)])).toBe(true);
  });

  it('leaves a group three has not placed yet to three', () => {
    expect(areReplayable([{ ...placedGroup(1), __size: undefined }])).toBe(false);
  });

  it('leaves an array value to three', () => {
    expect(areReplayable([placedGroup([1, 2])])).toBe(false);
  });

  it('leaves a Matrix3 to three, which pads its columns', () => {
    expect(areReplayable([placedGroup(new THREE.Matrix3())])).toBe(false);
  });
});

describe('bindGroups', () => {
  it("writes a group's values into a buffer of its own and binds that buffer to the program's block", () => {
    const { renderer, gl, calls } = blockRenderer();
    bindGroups(renderer, gl, [placedGroup(new THREE.Vector2(955, 756))], {} as WebGLProgram);
    expect(calls).toEqual(['allocate', 'write 0 955,756', 'map', 'bind own']);
  });

  it('writes a value only when it changed since its last write', () => {
    const { renderer, gl, calls } = blockRenderer();
    const group = placedGroup(new THREE.Vector2(1, 2));
    bindGroups(renderer, gl, [group], {} as WebGLProgram);
    bindGroups(renderer, gl, [group], {} as WebGLProgram);
    (group.uniforms[0] as { value: THREE.Vector2 }).value.set(3, 4);
    bindGroups(renderer, gl, [group], {} as WebGLProgram);
    expect(calls.filter((call) => call.startsWith('write'))).toEqual(['write 0 1,2', 'write 0 3,4']);
  });
});
