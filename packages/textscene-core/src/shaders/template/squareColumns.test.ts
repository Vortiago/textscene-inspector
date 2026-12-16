import { describe, expect, it } from 'vitest';
import { printExpression } from '../language/printer.js';
import { isShortColumn, squareIndex } from './squareColumns.js';
import { intOf, operatorOf, variableOf } from './expressionNodes.testkit.js';

const index = (matrixType: string, columnType: string) =>
  operatorOf('OP_INDEX', columnType, [variableOf('m', matrixType), intOf(1)]);

describe('isShortColumn', () => {
  it('holds for a column of a matrix with fewer rows than columns', () => {
    expect(isShortColumn(index('mat4x3', 'vec3'))).toBe(true);
  });

  it('does not hold for a column of a matrix with more rows than columns', () => {
    expect(isShortColumn(index('mat3x4', 'vec4'))).toBe(false);
  });

  it('does not hold for a column of a square matrix', () => {
    expect(isShortColumn(index('mat3', 'vec3'))).toBe(false);
  });

  it('does not hold for an operator that is no index', () => {
    const sum = operatorOf('OP_ADD', 'mat4x3', [variableOf('a', 'mat4x3'), variableOf('b', 'mat4x3')]);
    expect(isShortColumn(sum)).toBe(false);
  });

  it('does not hold for an expression that is no operator', () => {
    expect(isShortColumn(variableOf('m', 'mat4x3'))).toBe(false);
  });
});

describe('squareIndex', () => {
  const squaredIndex = (original: ReturnType<typeof index>, squareSide: string) =>
    squareIndex(original, { ...original, operands: [variableOf('m', squareSide), original.operands[1]!] });

  it('reads a short column as its rows, without the zero lanes of its square', () => {
    const original = index('mat4x3', 'vec3');
    const read = squaredIndex(original, 'mat4');
    expect(read.type).toBe('vec3');
    expect(printExpression(read)).toBe('(m[1]).xyz');
  });

  it('keeps a column of the square and gives it the type the original has', () => {
    const original = index('mat3x4', 'vec4');
    const read = squaredIndex(original, 'mat4');
    expect(read.type).toBe('vec4');
    expect(printExpression(read)).toBe('m[1]');
  });

  it('keeps the type of a column of a square matrix', () => {
    expect(squaredIndex(index('mat3', 'vec3'), 'mat3').type).toBe('vec3');
  });
});
