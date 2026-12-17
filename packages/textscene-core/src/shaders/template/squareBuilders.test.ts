import { describe, expect, it } from 'vitest';
import { printExpression } from '../language/printer.js';
import { ShadingLanguageError } from '../language/shadingLanguageError.js';
import {
  columnOf,
  constant,
  laneOf,
  lanesBetween,
  lanesOf,
  matrixOf,
  padded,
  repeatable,
  vectorOf,
  zero,
} from './squareBuilders.js';
import { AT, builtInCallOf, operatorOf, userCallOf, variableOf } from './expressionNodes.testkit.js';

const v2 = variableOf('v', 'vec2');
const v4 = variableOf('v', 'vec4');

describe('constant', () => {
  it('makes a float constant at the position of the node it stands for', () => {
    expect(constant(v2, 2.5)).toEqual({ kind: 'constant', type: 'float', values: [2.5], position: AT });
  });
});

describe('zero', () => {
  it('makes a float constant of zero', () => {
    expect(zero(v2)).toMatchObject({ type: 'float', values: [0] });
  });
});

describe('vectorOf', () => {
  it('constructs a vector of the size from its operands', () => {
    const vector = vectorOf(3, [v2, constant(v2, 1)]);
    expect(vector.type).toBe('vec3');
    expect(printExpression(vector)).toBe('vec3(v, 1.0)');
  });

  it('constructs a vector from one operand', () => {
    expect(printExpression(vectorOf(4, [zero(v2)]))).toBe('vec4(0.0)');
  });
});

describe('matrixOf', () => {
  it('constructs a square matrix from its columns', () => {
    const matrix = matrixOf(2, [v2, v2]);
    expect(matrix.type).toBe('mat2');
    expect(printExpression(matrix)).toBe('mat2(v, v)');
  });
});

describe('padded', () => {
  it('appends zero lanes up to the size', () => {
    expect(printExpression(padded(v2, 4))).toBe('vec4(v, 0.0, 0.0)');
  });

  it('keeps a vector that has the size already', () => {
    expect(padded(v4, 4)).toBe(v4);
  });

  it('keeps a vector that has more lanes than the size', () => {
    expect(padded(v4, 2)).toBe(v4);
  });
});

describe('lanesBetween', () => {
  it('swizzles the lanes from the first up to the last', () => {
    expect(printExpression(lanesBetween(v4, 1, 3))).toBe('v.yz');
  });

  it('keeps the vector when the range is all its lanes', () => {
    expect(lanesBetween(v4, 0, 4)).toBe(v4);
  });

  it('keeps the vector when the range runs past its lanes', () => {
    expect(lanesBetween(v2, 0, 4)).toBe(v2);
  });

  it('refuses an empty range', () => {
    expect(() => lanesBetween(v4, 2, 2)).toThrow('expected a swizzle of vec4');
  });
});

describe('lanesOf', () => {
  it('takes the first lanes of a vector', () => {
    expect(printExpression(lanesOf(v4, 3))).toBe('v.xyz');
  });

  it('keeps a vector that has no more lanes', () => {
    expect(lanesOf(v2, 3)).toBe(v2);
  });
});

describe('laneOf', () => {
  it('takes one lane by its index', () => {
    expect(printExpression(laneOf(v4, 3))).toBe('v.w');
  });

  it('refuses a lane the vector lacks', () => {
    expect(() => laneOf(v2, 2)).toThrow('expected a swizzle of vec2');
  });
});

describe('columnOf', () => {
  it('indexes a column of a matrix as a vector of its side', () => {
    const column = columnOf(variableOf('m', 'mat3'), 1);
    expect(column.type).toBe('vec3');
    expect(printExpression(column)).toBe('m[1]');
  });
});

describe('repeatable', () => {
  it('returns an operand that only reads', () => {
    const sum = operatorOf('OP_ADD', 'vec2', [v2, v2]);
    expect(repeatable(sum)).toBe(sum);
  });

  it('refuses an assignment', () => {
    const assignment = operatorOf('OP_ASSIGN_ADD', 'vec2', [v2, v2]);
    expect(() => repeatable(assignment)).toThrow(ShadingLanguageError);
  });

  it('refuses an assignment inside an operand', () => {
    const inner = operatorOf('OP_POST_INCREMENT', 'float', [variableOf('i', 'float')]);
    expect(() => repeatable(operatorOf('OP_ADD', 'float', [inner, inner]))).toThrow('a write');
  });

  it('refuses a call of a function of the template, which may write', () => {
    expect(() => repeatable(userCallOf('shade', 'vec2', [v2]))).toThrow('shade() more than once');
  });

  it('refuses a built-in that writes an argument', () => {
    const f = variableOf('f', 'float');
    expect(() => repeatable(builtInCallOf('modf', [f, f]))).toThrow('modf() more than once');
  });

  it('accepts a built-in that only reads', () => {
    const call = builtInCallOf('normalize', [v2]);
    expect(repeatable(call)).toBe(call);
  });
});
