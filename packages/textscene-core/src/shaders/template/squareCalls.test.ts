import { describe, expect, it } from 'vitest';
import { printExpression } from '../language/printer.js';
import { ShadingLanguageError } from '../language/shadingLanguageError.js';
import { squareCall } from './squareCalls.js';
import {
  builtInCallOf,
  operatorOf,
  squaredParts,
  userCallOf,
  variableOf,
} from './expressionNodes.testkit.js';

describe('squareCall', () => {
  it('keeps a call of a function of the template and gives it the square type', () => {
    const original = userCallOf('shade', 'mat2x3', [variableOf('m', 'mat2x3')]);
    const call = squareCall(original, squaredParts(original));
    expect(call.type).toBe('mat3');
    expect(printExpression(call)).toBe('shade(m)');
  });

  it('keeps a built-in call that has no non-square matrix', () => {
    const original = builtInCallOf('normalize', [variableOf('v', 'vec3')]);
    expect(squareCall(original, original)).toBe(original);
  });

  it('gives a built-in call over a non-square matrix the overload of the squares', () => {
    const original = builtInCallOf('transpose', [variableOf('m', 'mat2x3')]);
    const call = squareCall(original, squaredParts(original));
    expect(call.type).toBe('mat3');
    expect(call).toMatchObject({ row: { args: ['mat3'], returns: 'mat3' } });
  });

  it('refuses a built-in call whose squares match no overload', () => {
    const original = builtInCallOf('transpose', [variableOf('m', 'mat2x3')]);
    const parts = { ...original, operands: [variableOf('t', 'sampler2D')] };
    expect(() => squareCall(original, parts)).toThrow('expected a GLSL overload transpose(sampler2D)');
  });

  it('builds an outer product of a column and a row as one scaled column for each row lane', () => {
    const original = builtInCallOf('outerProduct', [variableOf('c', 'vec3'), variableOf('r', 'vec2')]);
    const call = squareCall(original, squaredParts(original));
    expect(call.type).toBe('mat3');
    expect(printExpression(call)).toBe('mat3((c * r.x), (c * r.y), vec3(0.0))');
  });

  it('pads each column of an outer product that has fewer rows than columns', () => {
    const original = builtInCallOf('outerProduct', [variableOf('c', 'vec2'), variableOf('r', 'vec3')]);
    expect(printExpression(squareCall(original, squaredParts(original)))).toBe(
      'mat3(vec3((c * r.x), 0.0), vec3((c * r.y), 0.0), vec3((c * r.z), 0.0))'
    );
  });

  it('refuses an outer product whose operand the columns read more than once', () => {
    const stepped = operatorOf('OP_POST_INCREMENT', 'vec3', [variableOf('c', 'vec3')]);
    const original = builtInCallOf('outerProduct', [stepped, variableOf('r', 'vec2')]);
    expect(() => squareCall(original, squaredParts(original))).toThrow(ShadingLanguageError);
  });
});
