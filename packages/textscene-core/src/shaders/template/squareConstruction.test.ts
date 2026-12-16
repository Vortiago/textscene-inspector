import { describe, expect, it } from 'vitest';
import { printExpression } from '../language/printer.js';
import type { ConstantNode } from '../language/shaderTree.js';
import { squareConstant, squareConstruction } from './squareConstruction.js';
import { AT, operatorOf, squaredParts, variableOf } from './expressionNodes.testkit.js';

const constantOf = (type: string, values: number[]): ConstantNode => ({
  kind: 'constant',
  type,
  values,
  position: AT,
});

const constructed = (type: string, ...operands: [string, string][]) => {
  const original = operatorOf(
    'OP_CONSTRUCT',
    type,
    operands.map(([name, operandType]) => variableOf(name, operandType))
  );
  return squareConstruction(original, squaredParts(original));
};

describe('squareConstant', () => {
  it('lays the columns of a matrix with more rows in the lanes of its square, zero after them', () => {
    const squared = squareConstant(constantOf('mat2x3', [1, 2, 3, 4, 5, 6]));
    expect(squared.type).toBe('mat3');
    expect(squared.values).toEqual([1, 2, 3, 4, 5, 6, 0, 0, 0]);
  });

  it('pads each column of a matrix with more columns up to the side', () => {
    const squared = squareConstant(constantOf('mat3x2', [1, 2, 3, 4, 5, 6]));
    expect(squared.type).toBe('mat3');
    expect(squared.values).toEqual([1, 2, 0, 3, 4, 0, 5, 6, 0]);
  });

  it('keeps a constant of a square matrix', () => {
    const square = constantOf('mat2', [1, 2, 3, 4]);
    expect(squareConstant(square)).toBe(square);
  });

  it('keeps a constant of a vector', () => {
    const vector = constantOf('vec3', [1, 2, 3]);
    expect(squareConstant(vector)).toBe(vector);
  });
});

describe('squareConstruction', () => {
  it('gives one scalar to the diagonal and zero elsewhere', () => {
    expect(printExpression(constructed('mat2x3', ['s', 'float']))).toBe(
      'mat3(vec3(s, 0.0, 0.0), vec3(0.0, s, 0.0), vec3(0.0))'
    );
  });

  it('stops the diagonal where the rows end', () => {
    expect(printExpression(constructed('mat3x2', ['s', 'float']))).toBe(
      'mat3(vec3(s, 0.0, 0.0), vec3(0.0, s, 0.0), vec3(0.0))'
    );
  });

  it('takes a column from each vector of the right size and adds a zero column', () => {
    expect(printExpression(constructed('mat2x3', ['a', 'vec3'], ['b', 'vec3']))).toBe(
      'mat3(a, b, vec3(0.0))'
    );
  });

  it('pads a column of fewer rows than the side', () => {
    expect(printExpression(constructed('mat3x2', ['a', 'vec2'], ['b', 'vec2'], ['c', 'vec2']))).toBe(
      'mat3(vec3(a, 0.0), vec3(b, 0.0), vec3(c, 0.0))'
    );
  });

  it('fills a column from scalars in order', () => {
    const six = ['a', 'b', 'c', 'd', 'e', 'f'].map((name): [string, string] => [name, 'float']);
    expect(printExpression(constructed('mat2x3', ...six))).toBe(
      'mat3(vec3(a, b, c), vec3(d, e, f), vec3(0.0))'
    );
  });

  it('carries the lanes a vector has to spare into the next column', () => {
    expect(printExpression(constructed('mat2x3', ['v', 'vec4'], ['w', 'vec2']))).toBe(
      'mat3(v.xyz, vec3(v.w, w), vec3(0.0))'
    );
  });

  it('takes the elements of a matrix the source has and the identity for the rest', () => {
    expect(printExpression(constructed('mat4x3', ['m', 'mat2']))).toBe(
      'mat4(vec4((m[0]).x, (m[0]).y, 0.0, 0.0), vec4((m[1]).x, (m[1]).y, 0.0, 0.0), ' +
        'vec4(0.0, 0.0, 1.0, 0.0), vec4(0.0, 0.0, 0.0, 0.0))'
    );
  });

  it('drops the columns and rows of a matrix that the target lacks', () => {
    expect(printExpression(constructed('mat2x3', ['m', 'mat3']))).toBe(
      'mat3(vec3((m[0]).x, (m[0]).y, (m[0]).z), vec3((m[1]).x, (m[1]).y, (m[1]).z), vec3(0.0, 0.0, 0.0))'
    );
  });

  it('keeps a construction that has no non-square matrix in the square types', () => {
    const construction = constructed('mat3', ['a', 'vec3'], ['b', 'vec3'], ['c', 'vec3']);
    expect(construction.type).toBe('mat3');
    expect(printExpression(construction)).toBe('mat3(a, b, c)');
  });

  it('refuses a scalar the diagonal reads more than once', () => {
    const stepped = operatorOf('OP_POST_INCREMENT', 'float', [variableOf('i', 'float')]);
    const original = operatorOf('OP_CONSTRUCT', 'mat2x3', [stepped]);
    expect(() => squareConstruction(original, original)).toThrow('more than once');
  });

  it('refuses a vector that two columns share, when it writes', () => {
    const stepped = operatorOf('OP_POST_INCREMENT', 'vec4', [variableOf('v', 'vec4')]);
    const original = operatorOf('OP_CONSTRUCT', 'mat2x3', [stepped, variableOf('w', 'vec2')]);
    expect(() => squareConstruction(original, original)).toThrow('more than once');
  });

  it('refuses a matrix source that writes, as each element reads it', () => {
    const stepped = operatorOf('OP_POST_INCREMENT', 'mat2', [variableOf('m', 'mat2')]);
    const original = operatorOf('OP_CONSTRUCT', 'mat4x3', [stepped]);
    expect(() => squareConstruction(original, squaredParts(original))).toThrow('more than once');
  });
});
