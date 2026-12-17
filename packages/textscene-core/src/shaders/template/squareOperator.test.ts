import { describe, expect, it } from 'vitest';
import { mentionsNonSquare, squareOperator } from './squareOperator.js';
import { operatorOf, variableOf } from './expressionNodes.testkit.js';

const sumOf = (type: string) => operatorOf('OP_ADD', type, [variableOf('a', type), variableOf('b', type)]);

describe('mentionsNonSquare', () => {
  it('holds when the result is a non-square matrix', () => {
    expect(mentionsNonSquare(sumOf('mat2x3'))).toBe(true);
  });

  it('holds when only an operand is a non-square matrix', () => {
    const product = operatorOf('OP_MUL', 'vec2', [variableOf('m', 'mat3x2'), variableOf('v', 'vec3')]);
    expect(mentionsNonSquare(product)).toBe(true);
  });

  it('does not hold when every type is a square matrix, a vector or a scalar', () => {
    expect(mentionsNonSquare(sumOf('mat3'))).toBe(false);
    expect(mentionsNonSquare(sumOf('vec3'))).toBe(false);
  });
});

describe('squareOperator', () => {
  it('gives the operator the square type and the row of the square operands', () => {
    const original = sumOf('mat2x3');
    const parts = operatorOf('OP_ADD', 'mat2x3', [variableOf('a', 'mat3'), variableOf('b', 'mat3')]);
    const squared = squareOperator(original, parts);
    expect(squared.type).toBe('mat3');
    expect(squared).toMatchObject({ row: { args: ['mat3', 'mat3'], returns: 'mat3' } });
  });

  it('builds the row of a construction from the types of its square operands', () => {
    const original = operatorOf('OP_CONSTRUCT', 'mat2x3', [variableOf('c', 'vec3'), variableOf('d', 'vec3')]);
    const squared = squareOperator(original, original);
    expect(squared.type).toBe('mat3');
    expect(squared).toMatchObject({ row: { returns: 'mat3', args: ['vec3', 'vec3'] } });
  });

  it('keeps the row and the type of an operator on no non-square matrix', () => {
    const original = sumOf('vec3');
    const squared = squareOperator(original, original);
    expect(squared).toEqual(original);
  });
});
