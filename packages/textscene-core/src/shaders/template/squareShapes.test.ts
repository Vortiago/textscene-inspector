import { describe, expect, it } from 'vitest';
import { glslShapeOf } from './glslTypes.js';
import { isMatrixType, isVector, nonSquareShape, sideOf, squareType } from './squareShapes.js';

describe('sideOf', () => {
  it('takes the larger of the columns and the rows', () => {
    expect(sideOf({ scalar: 'float', columns: 2, rows: 4 })).toBe(4);
    expect(sideOf({ scalar: 'float', columns: 3, rows: 2 })).toBe(3);
  });

  it('takes the side of a square matrix', () => {
    expect(sideOf({ scalar: 'float', columns: 3, rows: 3 })).toBe(3);
  });
});

describe('nonSquareShape', () => {
  it('gives the shape of a matrix with unequal columns and rows', () => {
    expect(nonSquareShape('mat3x4')).toEqual(glslShapeOf('mat3x4'));
  });

  it('gives nothing for a square matrix', () => {
    expect(nonSquareShape('mat3')).toBeUndefined();
  });

  it('gives nothing for a vector', () => {
    expect(nonSquareShape('vec4')).toBeUndefined();
  });

  it('gives nothing for a type that is no value', () => {
    expect(nonSquareShape('sampler2D')).toBeUndefined();
  });
});

describe('squareType', () => {
  it('names the square that holds a matrix with more rows', () => {
    expect(squareType('mat2x4')).toBe('mat4');
  });

  it('names the square that holds a matrix with more columns', () => {
    expect(squareType('mat4x3')).toBe('mat4');
  });

  it('keeps the 16-bit float of a half matrix', () => {
    expect(squareType('f16mat2x3')).toBe('f16mat3');
  });

  it('keeps any other type', () => {
    expect(squareType('mat3')).toBe('mat3');
    expect(squareType('vec3')).toBe('vec3');
    expect(squareType('Light')).toBe('Light');
  });
});

describe('isMatrixType', () => {
  it('holds for a square and a non-square matrix', () => {
    expect(isMatrixType('mat2')).toBe(true);
    expect(isMatrixType('mat2x3')).toBe(true);
  });

  it('does not hold for a vector or a scalar', () => {
    expect(isMatrixType('vec2')).toBe(false);
    expect(isMatrixType('float')).toBe(false);
  });

  it('does not hold for a type that is no value', () => {
    expect(isMatrixType('sampler2D')).toBe(false);
  });
});

describe('isVector', () => {
  it('holds for a vector of two to four lanes', () => {
    expect(isVector('vec2')).toBe(true);
    expect(isVector('ivec4')).toBe(true);
  });

  it('does not hold for a scalar', () => {
    expect(isVector('float')).toBe(false);
  });

  it('does not hold for a matrix', () => {
    expect(isVector('mat2')).toBe(false);
  });

  it('does not hold for a type that is no value', () => {
    expect(isVector('Light')).toBe(false);
  });
});
