import { describe, expect, it } from 'vitest';
import { printExpression } from '../language/printer.js';
import { binaryOf, isSumOfMatrices, squareArithmetic } from './squareArithmetic.js';
import { operatorOf, squaredParts, variableOf } from './expressionNodes.testkit.js';

const squareOf = (op: string, type: string, ...operands: [string, string][]) => {
  const original = operatorOf(
    op,
    type,
    operands.map(([name, operandType]) => variableOf(name, operandType))
  );
  return squareArithmetic(original, squaredParts(original));
};

describe('squareArithmetic', () => {
  it('pads the vector of a matrix times a vector to the side of the square', () => {
    const product = squareOf('OP_MUL', 'vec4', ['m', 'mat3x4'], ['v', 'vec3']);
    expect(product.type).toBe('vec4');
    expect(printExpression(product)).toBe('(m * vec4(v, 0.0))');
  });

  it('reads as many lanes of a matrix times a vector as the matrix has rows', () => {
    expect(printExpression(squareOf('OP_MUL', 'vec3', ['m', 'mat4x3'], ['v', 'vec4']))).toBe('(m * v).xyz');
  });

  it('reads as many lanes of a vector times a matrix as the matrix has columns', () => {
    expect(printExpression(squareOf('OP_MUL', 'vec3', ['v', 'vec4'], ['m', 'mat3x4']))).toBe('(v * m).xyz');
  });

  it('pads the vector of a vector times a matrix to the side of the square', () => {
    expect(printExpression(squareOf('OP_MUL', 'vec4', ['v', 'vec3'], ['m', 'mat4x3']))).toBe(
      '(vec4(v, 0.0) * m)'
    );
  });

  it('takes the square result of a product of two matrices that is square', () => {
    expect(printExpression(squareOf('OP_MUL', 'mat3', ['a', 'mat4x3'], ['b', 'mat3x4']))).toBe(
      'mat3((a * b))'
    );
  });

  it('widens the smaller square of a product and pads a result that is not square', () => {
    const product = squareOf('OP_MUL', 'mat2x4', ['a', 'mat3x4'], ['b', 'mat2x3']);
    expect(product.type).toBe('mat4');
    expect(printExpression(product)).toBe('textscene_squarePadded2x4((a * mat4(b)))');
  });

  it('keeps the padding of a sum of two matrices, which adds zeros to zeros', () => {
    expect(printExpression(squareOf('OP_ADD', 'mat2x3', ['a', 'mat2x3'], ['b', 'mat2x3']))).toBe('(a + b)');
  });

  it('pads a matrix times a scalar again, as an infinite scalar turns a zero to NaN', () => {
    expect(printExpression(squareOf('OP_MUL', 'mat2x3', ['m', 'mat2x3'], ['s', 'float']))).toBe(
      'textscene_squarePadded2x3((m * s))'
    );
  });

  it('pads a matrix divided by a scalar again', () => {
    expect(printExpression(squareOf('OP_DIV', 'mat3x2', ['m', 'mat3x2'], ['s', 'float']))).toBe(
      'textscene_squarePadded3x2((m / s))'
    );
  });

  it('keeps an operation that has no non-square matrix', () => {
    const sum = squareOf('OP_ADD', 'vec3', ['a', 'vec3'], ['b', 'vec3']);
    expect(printExpression(sum)).toBe('(a + b)');
    expect(sum.type).toBe('vec3');
  });
});

describe('binaryOf', () => {
  it('names the operator a compound assignment applies', () => {
    expect(binaryOf('OP_ASSIGN_ADD')).toBe('OP_ADD');
    expect(binaryOf('OP_ASSIGN_MUL')).toBe('OP_MUL');
  });

  it('keeps an operator that is no compound assignment', () => {
    expect(binaryOf('OP_SUB')).toBe('OP_SUB');
  });

  it('keeps a plain assignment, which applies no operator', () => {
    expect(binaryOf('OP_ASSIGN')).toBe('OP_ASSIGN');
  });
});

describe('isSumOfMatrices', () => {
  const matrices = [variableOf('a', 'mat2x3'), variableOf('b', 'mat2x3')];

  it('holds for the sum and the difference of two matrices', () => {
    expect(isSumOfMatrices(operatorOf('OP_ADD', 'mat2x3', matrices))).toBe(true);
    expect(isSumOfMatrices(operatorOf('OP_SUB', 'mat2x3', matrices))).toBe(true);
  });

  it('holds for a compound sum of two matrices', () => {
    expect(isSumOfMatrices(operatorOf('OP_ASSIGN_ADD', 'mat2x3', matrices))).toBe(true);
  });

  it('does not hold for the product of two matrices', () => {
    expect(isSumOfMatrices(operatorOf('OP_MUL', 'mat2x3', matrices))).toBe(false);
  });

  it('does not hold for a sum of a matrix and a scalar', () => {
    const mixed = [variableOf('a', 'mat2x3'), variableOf('s', 'float')];
    expect(isSumOfMatrices(operatorOf('OP_ADD', 'mat2x3', mixed))).toBe(false);
  });
});
