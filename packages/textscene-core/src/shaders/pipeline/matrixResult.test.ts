import { Matrix3, Matrix4 } from 'three';
import { describe, expect, it, vi } from 'vitest';
import { matrixResult } from './matrixResult.js';

describe('matrixResult', () => {
  it('shares an unchanged input across objects and leaves the previous result intact on edits', () => {
    const compute = vi.fn((matrix: Matrix4) => matrix.clone().invert());
    const read = matrixResult(compute);
    const pose = new Matrix4().makeTranslation(1, 2, 3);
    const first = read(pose);
    expect(read(pose.clone())).toBe(first);
    pose.setPosition(5, 2, 3);
    const next = read(pose);
    expect(next.elements[12]).toBe(-5);
    expect(first.elements[12]).toBe(-1);
    expect(compute).toHaveBeenCalledTimes(2);
  });

  it('distinguishes signed zero and the same prefix of a differently sized matrix', () => {
    const read = matrixResult((matrix: Matrix3 | Matrix4) => matrix.clone());
    const basis = new Matrix3();
    const first = read(basis);
    basis.elements[1] = -0;
    const signed = read(basis);
    expect(signed.elements[1]).toBe(-0);
    expect(first.elements[1]).toBe(0);
    const large = new Matrix4().fromArray([...basis.elements, 1, 2, 3, 4, 5, 6, 7]);
    expect(read(large)).toEqual(large);
    expect(read(basis)).toEqual(basis);
  });

  it('does not associate a failed calculation with an earlier result', () => {
    const read = matrixResult((matrix: Matrix4) => {
      if (matrix.elements[0] === 0) throw new Error('singular lens');
      return matrix.clone();
    });
    const lens = new Matrix4();
    const valid = read(lens);
    const invalid = new Matrix4().makeScale(0, 1, 1);
    expect(() => read(invalid)).toThrow('singular lens');
    expect(() => read(invalid)).toThrow('singular lens');
    expect(read(lens)).toBe(valid);
  });
});
