import { describe, expect, it } from 'vitest';
import { printExpression } from '../language/printer.js';
import { ShadingLanguageError } from '../language/shadingLanguageError.js';
import { squareAssignment, squareStep } from './squareAssignments.js';
import { intOf, operatorOf, squaredParts, variableOf } from './expressionNodes.testkit.js';

const indexedColumn = (matrixType: string, columnType: string) =>
  operatorOf('OP_INDEX', columnType, [variableOf('m', matrixType), intOf(1)]);

describe('squareAssignment', () => {
  it('writes a short column as its rows, padded with the zeros of its square', () => {
    const original = operatorOf('OP_ASSIGN', 'vec3', [
      indexedColumn('mat4x3', 'vec3'),
      variableOf('v', 'vec3'),
    ]);
    const parts = operatorOf('OP_ASSIGN', 'vec4', [indexedColumn('mat4', 'vec4'), variableOf('v', 'vec3')]);
    const written = squareAssignment(original, parts);
    expect(written.type).toBe('vec4');
    expect(printExpression(written)).toBe('(m[1] = vec4(v, 0.0))');
  });

  it('combines a compound write to a short column in its rows before it pads', () => {
    const original = operatorOf('OP_ASSIGN_ADD', 'vec3', [
      indexedColumn('mat4x3', 'vec3'),
      variableOf('v', 'vec3'),
    ]);
    const parts = operatorOf('OP_ASSIGN_ADD', 'vec4', [
      indexedColumn('mat4', 'vec4'),
      variableOf('v', 'vec3'),
    ]);
    expect(printExpression(squareAssignment(original, parts))).toBe('(m[1] = vec4(((m[1]).xyz + v), 0.0))');
  });

  it('refuses a compound write to a short column whose target the square reads twice', () => {
    const target = operatorOf('OP_INDEX', 'vec3', [
      variableOf('m', 'mat4x3'),
      operatorOf('OP_POST_INCREMENT', 'int', [variableOf('i', 'int')]),
    ]);
    const original = operatorOf('OP_ASSIGN_ADD', 'vec3', [target, variableOf('v', 'vec3')]);
    const parts = operatorOf('OP_ASSIGN_ADD', 'vec4', [
      operatorOf('OP_INDEX', 'vec4', [variableOf('m', 'mat4'), target.operands[1]!]),
      variableOf('v', 'vec3'),
    ]);
    expect(() => squareAssignment(original, parts)).toThrow(ShadingLanguageError);
  });

  it('writes a compound product of a matrix as an assignment of the padded product', () => {
    const original = operatorOf('OP_ASSIGN_MUL', 'mat2x3', [
      variableOf('m', 'mat2x3'),
      variableOf('s', 'float'),
    ]);
    expect(printExpression(squareAssignment(original, squaredParts(original)))).toBe(
      '(m = textscene_squarePadded2x3((m * s)))'
    );
  });

  it('keeps a compound sum of matrices, which adds zeros to zeros', () => {
    const original = operatorOf('OP_ASSIGN_ADD', 'mat2x3', [
      variableOf('m', 'mat2x3'),
      variableOf('n', 'mat2x3'),
    ]);
    const written = squareAssignment(original, squaredParts(original));
    expect(written.type).toBe('mat3');
    expect(printExpression(written)).toBe('(m += n)');
  });

  it('keeps a plain assignment of a matrix in the type of its square', () => {
    const original = operatorOf('OP_ASSIGN', 'mat2x3', [
      variableOf('m', 'mat2x3'),
      variableOf('n', 'mat2x3'),
    ]);
    const written = squareAssignment(original, squaredParts(original));
    expect(written.type).toBe('mat3');
    expect(printExpression(written)).toBe('(m = n)');
  });

  it('refuses a compound product whose matrix target the square reads twice', () => {
    const target = operatorOf('OP_INDEX', 'mat2x3', [
      variableOf('a', 'mat2x3'),
      operatorOf('OP_POST_INCREMENT', 'int', [variableOf('i', 'int')]),
    ]);
    const original = operatorOf('OP_ASSIGN_MUL', 'mat2x3', [target, variableOf('s', 'float')]);
    expect(() => squareAssignment(original, squaredParts(original))).toThrow('more than once');
  });

  it('keeps an assignment that has no non-square matrix', () => {
    const original = operatorOf('OP_ASSIGN', 'vec3', [variableOf('a', 'vec3'), variableOf('b', 'vec3')]);
    expect(squareAssignment(original, original)).toEqual(original);
  });
});

describe('squareStep', () => {
  it('keeps a step of a vector', () => {
    const original = operatorOf('OP_POST_INCREMENT', 'vec3', [variableOf('v', 'vec3')]);
    expect(printExpression(squareStep(original, original))).toBe('v++');
  });

  it('keeps a step of a square matrix', () => {
    const original = operatorOf('OP_DECREMENT', 'mat3', [variableOf('m', 'mat3')]);
    expect(squareStep(original, original).type).toBe('mat3');
  });

  it('refuses a step of a non-square matrix, whose padding it would add one to', () => {
    const original = operatorOf('OP_INCREMENT', 'mat2x3', [variableOf('m', 'mat2x3')]);
    expect(() => squareStep(original, squaredParts(original))).toThrow(
      'expected a ++ or -- of a vector or a square matrix, got mat2x3'
    );
  });
});
