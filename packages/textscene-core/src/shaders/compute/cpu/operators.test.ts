import { describe, expect, it } from 'vitest';
import { binaryOperation, mapLanePairs, mapLanes, shapeOf, stepped, unaryOperation } from './operators.js';

const INT_MAX = 0x7fffffff;
const INT_MIN = -0x80000000;
const UINT_MAX = 0xffffffff;

const binary = (op: string, leftType: string, rightType: string) => {
  const operation = binaryOperation(op, leftType, rightType);
  if (!operation) throw new Error(`expected ${op} on ${leftType} and ${rightType}`);
  return operation;
};

const unary = (op: string, type: string) => {
  const operation = unaryOperation(op, type);
  if (!operation) throw new Error(`expected ${op} on ${type}`);
  return operation;
};

describe('mapLanes', () => {
  it('applies the function to a scalar operand itself', () => {
    expect(mapLanes(true, (lane: number) => lane + 1)(4)).toBe(5);
  });

  it('applies the function to each lane of a vector operand', () => {
    expect(mapLanes(false, (lane: number) => lane * 2)([1, 2, 3])).toEqual([2, 4, 6]);
  });

  it('gives an empty array for a vector of no lanes', () => {
    expect(mapLanes(false, (lane: number) => lane)([])).toEqual([]);
  });
});

describe('mapLanePairs', () => {
  const subtract = (a: number, b: number) => a - b;

  it('applies the function to two scalars', () => {
    expect(mapLanePairs(true, true, subtract)(5, 2)).toBe(3);
  });

  it('pairs a scalar on the left with each lane of the right', () => {
    expect(mapLanePairs(true, false, subtract)(10, [1, 2])).toEqual([9, 8]);
  });

  it('pairs a scalar on the right with each lane of the left', () => {
    expect(mapLanePairs(false, true, subtract)([10, 20], 1)).toEqual([9, 19]);
  });

  it('pairs the matching lanes of two vectors', () => {
    expect(mapLanePairs(false, false, subtract)([10, 20], [1, 2])).toEqual([9, 18]);
  });

  it('gives an empty array for two vectors of no lanes', () => {
    expect(mapLanePairs(false, false, subtract)([], [])).toEqual([]);
  });
});

describe('shapeOf', () => {
  it('gives the scalar, columns and rows of a vector', () => {
    expect(shapeOf('ivec3')).toEqual({ scalar: 'int', columns: 1, rows: 3 });
  });

  it('gives the columns and rows of a matrix', () => {
    expect(shapeOf('mat3x2')).toEqual({ scalar: 'float', columns: 3, rows: 2 });
  });

  it('refuses a type that is no value type, naming it', () => {
    expect(() => shapeOf('sampler2D')).toThrow('expected a value type, got sampler2D');
  });
});

describe('binaryOperation', () => {
  it('wraps a 32-bit integer sum', () => {
    expect(binary('OP_ADD', 'int', 'int')(INT_MAX, 1)).toBe(INT_MIN);
  });

  it('wraps an unsigned difference', () => {
    expect(binary('OP_SUB', 'uint', 'uint')(0, 1)).toBe(UINT_MAX);
  });

  it('rounds a float result to 32 bits', () => {
    expect(binary('OP_ADD', 'float', 'float')(0.1, 0.2)).toBe(Math.fround(0.1 + 0.2));
  });

  it('applies a scalar to each lane of a vector', () => {
    expect(binary('OP_MUL', 'vec2', 'float')([1, 2], 3)).toEqual([3, 6]);
    expect(binary('OP_SUB', 'float', 'vec2')(10, [1, 2])).toEqual([9, 8]);
  });

  it('multiplies a matrix by a vector, the matrix held column by column', () => {
    const columns = [1, 2, 3, 4];
    expect(binary('OP_MUL', 'mat2', 'vec2')(columns, [1, 1])).toEqual([4, 6]);
  });

  it('multiplies a vector by a matrix, as a row', () => {
    const columns = [1, 2, 3, 4];
    expect(binary('OP_MUL', 'vec2', 'mat2')([1, 1], columns)).toEqual([3, 7]);
  });

  it('multiplies two matrices, the identity leaving the other as it is', () => {
    const identity = [1, 0, 0, 1];
    const matrix = [1, 2, 3, 4];
    expect(binary('OP_MUL', 'mat2', 'mat2')(identity, matrix)).toEqual(matrix);
    expect(binary('OP_MUL', 'mat2', 'mat2')(matrix, matrix)).toEqual([7, 10, 15, 22]);
  });

  it('multiplies a matrix by a scalar lane by lane', () => {
    expect(binary('OP_MUL', 'mat2', 'float')([1, 2, 3, 4], 2)).toEqual([2, 4, 6, 8]);
  });

  it('compares two values for equality, whole arrays included', () => {
    expect(binary('OP_EQUAL', 'vec2', 'vec2')([1, 2], [1, 2])).toBe(true);
    expect(binary('OP_NOT_EQUAL', 'vec2', 'vec2')([1, 2], [1, 3])).toBe(true);
  });

  it('compares equality of a type it holds no shape for', () => {
    expect(binary('OP_EQUAL', 'Pair', 'Pair')([1, [2]], [1, [2]])).toBe(true);
  });

  it('gives the exclusive or of two bools', () => {
    expect(binary('OP_XOR', 'bool', 'bool')(true, false)).toBe(true);
    expect(binary('OP_XOR', 'bool', 'bool')(true, true)).toBe(false);
  });

  it('orders two numbers, the boundary by the operator', () => {
    expect(binary('OP_LESS', 'int', 'int')(1, 1)).toBe(false);
    expect(binary('OP_LESS_EQUAL', 'int', 'int')(1, 1)).toBe(true);
    expect(binary('OP_GREATER', 'int', 'int')(2, 1)).toBe(true);
    expect(binary('OP_GREATER_EQUAL', 'int', 'int')(0, 1)).toBe(false);
  });

  it('gives nothing for an operator it does not hold on that scalar', () => {
    expect(binaryOperation('OP_MOD', 'float', 'float')).toBeUndefined();
    expect(binaryOperation('OP_NO_SUCH', 'int', 'int')).toBeUndefined();
  });

  it('gives nothing for arithmetic on a type that has no shape', () => {
    expect(binaryOperation('OP_ADD', 'Pair', 'Pair')).toBeUndefined();
  });
});

describe('unaryOperation', () => {
  it('negates a bool for OP_NOT', () => {
    expect(unary('OP_NOT', 'bool')(true)).toBe(false);
    expect(unary('OP_NOT', 'bool')(false)).toBe(true);
  });

  it('negates each lane of a vector', () => {
    expect(unary('OP_NEGATE', 'ivec2')([1, -2])).toEqual([-1, 2]);
  });

  it('wraps the negation of an unsigned integer', () => {
    expect(unary('OP_NEGATE', 'uint')(1)).toBe(UINT_MAX);
  });

  it('wraps the negation of the smallest signed integer to itself', () => {
    expect(unary('OP_NEGATE', 'int')(INT_MIN)).toBe(INT_MIN);
  });

  it('inverts the bits of a signed and an unsigned integer', () => {
    expect(unary('OP_BIT_INVERT', 'int')(0)).toBe(-1);
    expect(unary('OP_BIT_INVERT', 'uint')(0)).toBe(UINT_MAX);
  });

  it('gives nothing for an operator it does not hold', () => {
    expect(unaryOperation('OP_NO_SUCH', 'int')).toBeUndefined();
  });

  it('refuses a type that is no value type, naming it', () => {
    expect(() => unaryOperation('OP_NEGATE', 'sampler2D')).toThrow('expected a value type, got sampler2D');
  });
});

describe('stepped', () => {
  it('adds the delta to a scalar', () => {
    expect(stepped('int', 1)(4)).toBe(5);
    expect(stepped('float', -1)(0.5)).toBe(-0.5);
  });

  it('adds the delta to each lane of a vector', () => {
    expect(stepped('vec2', 1)([0.5, 1.5])).toEqual([1.5, 2.5]);
  });

  it('wraps a signed integer past its largest value', () => {
    expect(stepped('int', 1)(INT_MAX)).toBe(INT_MIN);
  });

  it('wraps an unsigned integer below zero', () => {
    expect(stepped('uint', -1)(0)).toBe(UINT_MAX);
  });

  it('rounds a float past the precision of 32 bits', () => {
    const FLOAT_INTEGER_LIMIT = 2 ** 24;
    expect(stepped('float', 1)(FLOAT_INTEGER_LIMIT)).toBe(FLOAT_INTEGER_LIMIT);
  });

  it('refuses a type that is no value type', () => {
    expect(() => stepped('sampler2D', 1)).toThrow('expected a value type, got sampler2D');
  });
});
