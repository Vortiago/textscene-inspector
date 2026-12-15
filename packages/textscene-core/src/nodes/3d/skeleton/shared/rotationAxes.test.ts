import { describe, expect, it } from 'vitest';
import { IDENTITY_BASIS } from '../../../../godot/math/basis';
import {
  projectionVector,
  projectedAngle,
  axisVector,
  basisVectorFromBoneAxis,
  secondaryRotationAxis,
} from './rotationAxes';

describe('look-at axes', () => {
  it.each([
    [0, [1, 4, 7]],
    [1, [-1, -4, -7]],
    [2, [2, 5, 8]],
    [3, [-2, -5, -8]],
    [4, [3, 6, 9]],
    [5, [-3, -6, -9]],
  ] as const)('takes signed column %d', (axis, [x, y, z]) => {
    expect(basisVectorFromBoneAxis([1, 2, 3, 4, 5, 6, 7, 8, 9], axis)).toEqual({ x, y, z });
  });
  it('returns zero for unknown axis values', () => {
    expect(axisVector(3)).toEqual({ x: 0, y: 0, z: 0 });
    expect(basisVectorFromBoneAxis(IDENTITY_BASIS, -1)).toEqual({ x: 0, y: 0, z: 0 });
  });
  it.each([
    [0, 3, 2],
    [1, 1, 3],
    [2, 2, 1],
  ] as const)('projects onto the plane of axis %d in Godot component order', (axis, x, y) => {
    expect(projectionVector({ x: 1, y: 2, z: 3 }, axis)).toEqual({ x, y });
  });
  it('returns a zero projection for an unknown axis', () => {
    expect(projectionVector({ x: 1, y: 2, z: 3 }, 3)).toEqual({ x: 0, y: 0 });
  });
  it('measures a signed turn in each local plane', () => {
    const target = { x: 1, y: 2, z: 3 };
    expect(projectedAngle(IDENTITY_BASIS, 4, target, 0)).toBeCloseTo(-Math.atan2(2, 3));
    expect(projectedAngle(IDENTITY_BASIS, 4, target, 1)).toBeCloseTo(Math.atan2(1, 3));
    expect(projectedAngle(IDENTITY_BASIS, 0, target, 2)).toBeCloseTo(Math.atan2(2, 1));
  });
  it('selects the first missing component of the summed axes, even for opposing axes', () => {
    expect(secondaryRotationAxis(3, 2)).toBe(0);
    expect(secondaryRotationAxis(5, 0)).toBe(1);
    expect(secondaryRotationAxis(0, 1)).toBe(2);
    expect(secondaryRotationAxis(1, 0)).toBe(0);
  });
  it('measures the signed turn in the chosen plane and drops the orthogonal component', () => {
    expect(projectedAngle(IDENTITY_BASIS, 4, { x: 2, y: 5, z: 0 }, 1)).toBeCloseTo(Math.PI / 2);
    expect(projectedAngle(IDENTITY_BASIS, 5, { x: 2, y: 5, z: 0 }, 1)).toBeCloseTo(-Math.PI / 2);
    expect(projectedAngle(IDENTITY_BASIS, 4, { x: 2, y: 5, z: 0 }, -1)).toEqual(0);
  });
});
