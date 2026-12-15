import { describe, expect, it } from 'vitest';
import { floatResultsOf } from './floatResults.testkit.js';

const HALF = 'float16_t';
const SMALL = 'float16_t(0.015625)';

const firstOf = (expression: string) =>
  floatResultsOf(`void main() { result.values[0] = float(${expression}); }`)[0];

describe('a half built-in that returns one lane', () => {
  it.each([
    ['dot', `dot(f16vec2(${HALF}(1.0), ${HALF}(1.0)), f16vec2(${HALF}(1.0), ${HALF}(0.00048828125)))`, 1],
    ['length', `length(f16vec2(${HALF}(1.0), ${SMALL}))`, 1],
    ['distance', `distance(f16vec2(${HALF}(1.0), ${SMALL}), f16vec2(${HALF}(0.0)))`, 1],
    ['determinant', `determinant(f16mat2(${HALF}(1.0), ${SMALL}, ${SMALL}, ${HALF}(1.0)))`, 1],
  ])('rounds %s to a half', (_name, expression, expected) => {
    expect(firstOf(expression)).toBe(expected);
  });
});

describe('a half matrix built-in', () => {
  const near = `${HALF}(1.0009765625)`;
  it.each([
    ['matrixCompMult', `matrixCompMult(f16mat2(${near}), f16mat2(${near}))[0][0]`, 1.001953125],
    [
      'outerProduct',
      `outerProduct(f16vec2(${near}, ${HALF}(0.0)), f16vec2(${near}, ${HALF}(0.0)))[0][0]`,
      1.001953125,
    ],
    [
      'inverse',
      `inverse(f16mat2(${HALF}(3.0), ${HALF}(0.0), ${HALF}(0.0), ${HALF}(3.0)))[0][0]`,
      0.333251953125,
    ],
  ])('rounds %s to a half', (_name, expression, expected) => {
    expect(firstOf(expression)).toBe(expected);
  });
});
