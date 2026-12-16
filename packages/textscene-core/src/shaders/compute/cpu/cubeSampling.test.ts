import { describe, expect, it } from 'vitest';
import { compileComputeStage } from '../compileCompute.js';
import { dispatchCompute } from '../dispatchCompute.js';

/** Faces of 1 by 1 texels in Vulkan's face order, +X to -Z, valued 10 to 60 and then 70 to 120. */
const faces = (layers: number) => ({
  width: 1,
  height: 1,
  depth: layers,
  format: 'DATA_FORMAT_R32_SFLOAT',
  bytes: Float32Array.from({ length: layers }, (_, face) => (face + 1) * 10).buffer,
});

/** The first channel `read` gives, over a cube at binding 0 and a cube array of two cubes at binding 1. */
function readOf(read: string): number[] {
  const text = `#version 450
layout(local_size_x = 1) in;
layout(set = 0, binding = 0) uniform samplerCube cube;
layout(set = 0, binding = 1) uniform samplerCubeArray cubes;
layout(set = 1, binding = 0, std430) buffer Results { vec4 value; } result;
void main() {
  result.value = ${read};
}
`;
  const { program, refusal } = compileComputeStage({ path: 'cubeSampling.glsl', text });
  if (!program) throw new Error(refusal.message);
  const { bindings } = dispatchCompute(program, {
    groups: [1, 1, 1],
    bindings: [
      { set: 0, binding: 0, image: faces(6) },
      { set: 0, binding: 1, image: faces(12) },
      { set: 1, binding: 0, buffer: new ArrayBuffer(16) },
    ],
  });
  return [...new Float32Array(bindings[2]!.buffer!)];
}

describe('a cube read', () => {
  it.each([
    ['+X', 'vec3(1.0, 0.2, -0.3)', 10],
    ['-X', 'vec3(-1.0, 0.4, 0.1)', 20],
    ['+Y', 'vec3(0.0, 1.0, 0.0)', 30],
    ['-Y', 'vec3(-0.1, -1.0, 0.45)', 40],
    ['+Z', 'vec3(0.2, -0.35, 1.0)', 50],
    ['-Z', 'vec3(-0.4, 0.3, -1.0)', 60],
  ])('reads the %s face its direction points at', (_face, direction, value) => {
    expect(readOf(`texture(cube, ${direction})`)[0]).toBe(value);
  });

  it('reads the face of the cube a cube array layer picks', () => {
    expect(readOf('texture(cubes, vec4(0.0, 1.0, 0.0, 1.0))')[0]).toBe(90);
  });

  it("gives a cube array's size as its face's width, height and cube count", () => {
    expect(readOf('vec4(textureSize(cubes, 0), 0.0)')).toEqual([1, 1, 2, 0]);
  });

  it('gathers from the face its direction points at', () => {
    expect(readOf('textureGather(cube, vec3(0.3, -0.2, -1.0), 0)')).toEqual([60, 60, 60, 60]);
  });
});
