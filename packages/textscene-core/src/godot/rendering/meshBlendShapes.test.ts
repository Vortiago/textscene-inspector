import { describe, expect, it } from 'vitest';
import { renderedBlendShapeWeight } from './meshBlendShapes';

describe('renderedBlendShapeWeight', () => {
  it.each([0.0001, -0.0001, 0.000100000001, Number.NaN])('draws no influence for %s', (weight) => {
    expect(renderedBlendShapeWeight(weight)).toBe(0);
  });

  it.each([0.00010001, -0.5, 1.5])('draws the weight %s', (weight) => {
    expect(renderedBlendShapeWeight(weight)).toBe(weight);
  });
});
