import { describe, expect, it } from 'vitest';
import {
  lodDistance,
  lodDistanceMultiplier,
  lodModelScale,
  screenMeshLodThreshold,
  surfaceLodIndex,
} from './meshLod';

const f = Math.fround;

describe('surfaceLodIndex', () => {
  // Floats, as Godot stores both.
  const lods = [0.1, 0.2, 0.4].map((edgeLength) => ({ edgeLength: f(edgeLength) }));

  it.each([
    { scale: 1, distance: 100, threshold: 0.0009, lod: 0, why: 'every LOD too coarse' },
    { scale: 1, distance: 100, threshold: 0.0015, lod: 1, why: 'the first LOD fits' },
    { scale: 1, distance: 200, threshold: 0.002, lod: 3, why: 'the coarsest fits' },
    { scale: 2, distance: 200, threshold: 0.002, lod: 2, why: 'scale doubles each edge' },
    { scale: 1, distance: 100, threshold: 0.002, lod: 2, why: 'an edge exactly at the threshold fits' },
    { scale: 0, distance: 100, threshold: 0.001, lod: 3, why: 'a zero bias picks the coarsest' },
    { scale: 1, distance: 0, threshold: 0.001, lod: 0, why: 'the camera inside the box' },
  ])('picks LOD $lod: $why', ({ scale, distance, threshold, lod }) => {
    expect(surfaceLodIndex(lods, scale, distance, f(threshold))).toBe(lod);
  });

  it('stops at the first LOD past the threshold, as the LODs grow', () => {
    const growing = [0.1, 0.5, 0.2].map((edgeLength) => ({ edgeLength: f(edgeLength) }));
    expect(surfaceLodIndex(growing, 1, 100, f(0.0021))).toBe(1);
  });
});

describe('lodDistance', () => {
  const box = { min: [0, 0, 0], max: [2, 2, 2] } as const;

  it.each([
    { camera: [1, 1, 1], distance: 0, why: 'inside the box' },
    { camera: [5, 1, 1], distance: 3, why: 'off one face' },
    { camera: [5, 6, 1], distance: 5, why: 'off an edge' },
    { camera: [-3, -4, 1], distance: 5, why: 'off the minimum corner side' },
  ])('is $distance $why', ({ camera, distance }) => {
    expect(lodDistance(box.min, box.max, camera, false)).toBeCloseTo(distance, 5);
  });

  it('is 1 for an orthogonal camera', () => {
    expect(lodDistance(box.min, box.max, [50, 0, 0], true)).toBe(1);
  });
});

describe('lodModelScale', () => {
  it.each([
    { basis: [1, 0, 0, 0, 1, 0, 0, 0, 1], scale: 1 },
    { basis: [2, 0, 0, 0, 3, 0, 0, 0, 0.5], scale: 3 },
    { basis: [-4, 0, 0, 0, 1, 0, 0, 0, 1], scale: 4 },
    { basis: [0, 2, 0, -2, 0, 0, 0, 0, 1], scale: 2 },
  ])('is the largest column length of $basis', ({ basis, scale }) => {
    expect(lodModelScale(columnMajorTransform(basis))).toBeCloseTo(scale, 6);
  });

  /** The column-major 4x4 elements of a row-major 3x3 basis, with no origin. */
  function columnMajorTransform(basis: number[]): number[] {
    const elements = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1];
    for (let row = 0; row < 3; row++)
      for (let column = 0; column < 3; column++) elements[column * 4 + row] = basis[row * 3 + column]!;
    return elements;
  }
});

describe('the projection and viewport terms', () => {
  it('multiplies distance by 2 / P[0][0]', () => {
    expect(lodDistanceMultiplier(1.5)).toBe(f(2 / 1.5));
  });

  it('gives a multiplier of 2 for a unit projection scale', () => {
    expect(lodDistanceMultiplier(1)).toBe(2);
  });

  it('gives an infinite multiplier for a zero projection scale', () => {
    expect(lodDistanceMultiplier(0)).toBe(Infinity);
  });

  it('gives a zero threshold for a zero pixel threshold', () => {
    expect(screenMeshLodThreshold(0, 1152)).toBe(0);
  });

  it('gives an infinite threshold for a zero width', () => {
    expect(screenMeshLodThreshold(1, 0)).toBe(Infinity);
  });

  it('spreads the threshold over the viewport width', () => {
    expect(screenMeshLodThreshold(1, 1152)).toBe(f(1 / 1152));
  });
});
