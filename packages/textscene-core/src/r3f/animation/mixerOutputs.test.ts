import { describe, expect, it } from 'vitest';
import { applyBlendShapeCutoff } from './mixerOutputs';

describe('applyBlendShapeCutoff', () => {
  it('preserves weights outside the cutoff', () => {
    const weights = [0.5, -0.5];
    applyBlendShapeCutoff(new Set([weights]));
    expect(weights).toEqual([0.5, -0.5]);
  });

  it('clears a weight that cannot produce a morph contribution', () => {
    const weights = [NaN];
    applyBlendShapeCutoff(new Set([weights]));
    expect(weights).toEqual([0]);
  });

  it('includes the float cutoff on every driven surface', () => {
    const first = [Math.fround(0.0001), 0.00010001];
    const second = [-Math.fround(0.0001), -0.00010001];
    applyBlendShapeCutoff(new Set([first, second]));
    expect(first).toEqual([0, 0.00010001]);
    expect(second).toEqual([0, -0.00010001]);
  });
});
