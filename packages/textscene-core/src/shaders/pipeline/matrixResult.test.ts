import { Matrix3, Matrix4, PerspectiveCamera } from 'three';
import { describe, expect, it, vi } from 'vitest';
import { matrixResult, sameMatrixElements } from './matrixResult.js';

describe('sameMatrixElements', () => {
  it('matches the values of a different matrix, even with spare room in the snapshot', () => {
    const basis = new Matrix3().makeRotation(0.3);
    const snapshot = new Float64Array(16);
    snapshot.set(basis.elements);
    snapshot[15] = 1;
    expect(sameMatrixElements(basis.clone().elements, snapshot)).toBe(true);
  });

  it('rejects an edit to the last component', () => {
    const lens = new Matrix4();
    const previous = new Float64Array(lens.elements);
    lens.elements[15] = 0;
    expect(sameMatrixElements(lens.elements, previous)).toBe(false);
  });

  it('distinguishes the two signs of zero', () => {
    const pose = new Matrix4();
    const previous = new Float64Array(pose.elements);
    pose.elements[12] = -0;
    expect(sameMatrixElements(pose.elements, previous)).toBe(false);
  });
});

describe('matrixResult', () => {
  it("keeps each camera's result through other views and leaves earlier results intact on edits", () => {
    const compute = vi.fn((matrix: Matrix4) => matrix.clone().invert());
    const camera = new PerspectiveCamera();
    const read = matrixResult(compute);
    const pose = new Matrix4().makeTranslation(1, 2, 3);
    const first = read(camera, pose);
    const other = new PerspectiveCamera();
    const second = read(other, new Matrix4());
    expect(second.elements[12]).toBe(0);
    expect(read(camera, pose.clone())).toBe(first);
    pose.setPosition(5, 2, 3);
    const next = read(camera, pose);
    expect(next.elements[12]).toBe(-5);
    expect(first.elements[12]).toBe(-1);
    expect(read(other, new Matrix4())).toBe(second);
    expect(compute).toHaveBeenCalledTimes(3);
  });

  it('distinguishes signed zero and the same prefix of a differently sized matrix', () => {
    const camera = new PerspectiveCamera();
    const read = matrixResult((matrix: Matrix3 | Matrix4) => matrix.clone());
    const basis = new Matrix3();
    const first = read(camera, basis);
    basis.elements[1] = -0;
    const signed = read(camera, basis);
    expect(signed.elements[1]).toBe(-0);
    expect(first.elements[1]).toBe(0);
    const large = new Matrix4().fromArray([...basis.elements, 1, 2, 3, 4, 5, 6, 7]);
    expect(read(camera, large)).toEqual(large);
    expect(read(camera, basis)).toEqual(basis);
  });

  it('does not associate a failed calculation with an earlier result', () => {
    const camera = new PerspectiveCamera();
    const read = matrixResult((matrix: Matrix4) => {
      if (matrix.elements[0] === 0) throw new Error('singular lens');
      return matrix.clone();
    });
    const lens = new Matrix4();
    const valid = read(camera, lens);
    const invalid = new Matrix4().makeScale(0, 1, 1);
    expect(() => read(camera, invalid)).toThrow('singular lens');
    expect(() => read(camera, invalid)).toThrow('singular lens');
    expect(read(camera, lens)).toBe(valid);
  });
});
