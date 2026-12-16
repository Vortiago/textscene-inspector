import { describe, expect, it } from 'vitest';
import { compileComputeStage } from '../compileCompute.js';
import { dispatchCompute } from '../dispatchCompute.js';
import { gatheredCube, sampledCube } from './cubeSampling.js';
import { BoundImage, formatOfName, type SamplerSettings } from './images.js';

/** Faces of `size` by `size` texels in Vulkan's face order, +X to -Z, valued 10 to 60 and then 70 to 120. */
const faces = (layers: number, size = 1, filter: 'nearest' | 'linear' = 'nearest') => ({
  width: size,
  height: size,
  depth: layers,
  format: 'DATA_FORMAT_R32_SFLOAT',
  bytes: Float32Array.from(
    { length: layers * size * size },
    (_, at) => (Math.floor(at / size / size) + 1) * 10
  ).buffer,
  sampler: { filter, repeat: 'repeat' as const },
});

/** The first channel `read` gives, over a cube at binding 0 and a cube array of two cubes at binding 1. */
function readOf(read: string, cube = faces(6)): number[] {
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
      { set: 0, binding: 0, image: cube },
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
    expect(readOf('textureGather(cube, vec3(0.3, -0.2, -1.0), 0)', faces(6, 4))).toEqual([60, 60, 60, 60]);
  });
});

describe('a linear cube read at a face edge', () => {
  const linear = faces(6, 2, 'linear');

  it('weighs the texels across the edge from the next face', () => {
    expect(readOf('texture(cube, vec3(1.0, 1.0, 0.0))', linear)[0]).toBeCloseTo(20, 5);
  });

  it('takes a corner texel as the mean of the three texels beside it', () => {
    expect(readOf('texture(cube, vec3(1.0, 1.0, 1.0))', linear)[0]).toBeCloseTo(30, 5);
  });

  it('gathers the texels across the edge from the next face', () => {
    expect(readOf('textureGather(cube, vec3(1.0, 1.0, 0.0), 0)', linear)).toEqual([10, 10, 30, 30]);
  });
});

/** `layers` faces of `size` by `size` float texels, each valued by `valueAt` of its layer, x and y. */
function cubeImage(
  layers: number,
  size: number,
  valueAt: (layer: number, x: number, y: number) => number,
  sampler: SamplerSettings = { filter: 'nearest', repeat: 'clamp' }
): BoundImage {
  const texels = Float32Array.from({ length: layers * size * size }, (_, at) =>
    valueAt(Math.floor(at / (size * size)), at % size, Math.floor(at / size) % size)
  );
  return new BoundImage(texels.buffer, formatOfName('DATA_FORMAT_R32_SFLOAT')!, size, size, layers, sampler);
}

/** Face `layer` of a 1 by 1 cube is valued 10 for +X, 20 for -X, and so on. */
const oneTexelFaces = (layers: number) => cubeImage(layers, 1, (layer) => (layer + 1) * 10);

/** A texel of a 2 by 2 face is valued 1 for (0, 0), 2 for (1, 0), 3 for (0, 1) and 4 for (1, 1). */
const quadFaces = (sampler?: SamplerSettings) => cubeImage(6, 2, (_, x, y) => 1 + x + 2 * y, sampler);

describe('sampledCube', () => {
  it('reads the face its direction points at, the largest axis deciding', () => {
    expect(sampledCube(oneTexelFaces(6), [1, 0.5, -0.5], false)[0]).toBe(10);
    expect(sampledCube(oneTexelFaces(6), [0.5, 0, -1], false)[0]).toBe(60);
  });

  it('prefers X over Y over Z on a tie', () => {
    expect(sampledCube(oneTexelFaces(6), [1, 1, 1], false)[0]).toBe(10);
    expect(sampledCube(oneTexelFaces(6), [0, 1, 1], false)[0]).toBe(30);
  });

  it('picks the texel the direction lands on within the face', () => {
    expect(sampledCube(quadFaces(), [1, 0.5, 0.5], false)[0]).toBe(1);
    expect(sampledCube(quadFaces(), [1, -0.5, -0.5], false)[0]).toBe(4);
  });

  it('reads the cube that the last lane of an array read picks', () => {
    expect(sampledCube(oneTexelFaces(12), [0, 0, 1, 1], true)[0]).toBe(110);
  });

  it('rounds a cube half way between two to the even one, as Vulkan rounds a layer (16.6.2)', () => {
    expect(sampledCube(oneTexelFaces(12), [0, 0, 1, 0.5], true)[0]).toBe(50);
  });

  it('clamps the cube of an array read to the cubes the image holds', () => {
    expect(sampledCube(oneTexelFaces(12), [0, 0, 1, 7], true)[0]).toBe(110);
    expect(sampledCube(oneTexelFaces(12), [0, 0, 1, -3], true)[0]).toBe(50);
  });

  it('weighs the four texels of a linear read at a face centre equally', () => {
    const linear = quadFaces({ filter: 'linear', repeat: 'clamp' });
    expect(sampledCube(linear, [1, 0, 0], false)[0]).toBeCloseTo(2.5, 6);
  });

  it('gives zeros for an image of no texels', () => {
    const empty = oneTexelFaces(6).empty;
    expect(sampledCube(empty, [1, 0, 0], false)).toEqual([0, 0, 0, 0]);
  });
});

describe('gatheredCube', () => {
  it('gives the component of the four texels a linear read weighs, from the top left clockwise', () => {
    expect(gatheredCube(quadFaces(), [1, 0, 0], false, 0)).toEqual([3, 4, 2, 1]);
  });

  it('gives the filled alpha of a one-channel format for component 3', () => {
    expect(gatheredCube(quadFaces(), [1, 0, 0], false, 3)).toEqual([1, 1, 1, 1]);
  });

  it('reads the cube that the last lane of an array read picks', () => {
    const cubes = cubeImage(12, 2, (layer) => layer);
    expect(gatheredCube(cubes, [0, 0, 1, 1], true, 0)).toEqual([10, 10, 10, 10]);
  });

  it('gives zeros for an image of no texels', () => {
    expect(gatheredCube(oneTexelFaces(6).empty, [1, 0, 0], false, 0)).toEqual([0, 0, 0, 0]);
  });
});
