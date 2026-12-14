import { describe, expect, it } from 'vitest';
import { skipsShadowEdge } from './shadowCasterCull.js';

describe('skipsShadowEdge', () => {
  it('keeps a triangle that defines a stable plane', () => {
    expect(skipsShadowEdge(3, 4, 5)).toBe(false);
  });

  it.each([
    [1000, 500, 500.5],
    [500, 1000, 500.5],
    [500, 500.5, 1000],
  ])('rejects a nearly collinear triangle with lengths %s, %s and %s', (a, b, c) =>
    expect(skipsShadowEdge(a, b, c)).toBe(true)
  );

  it('skips a tiny triangle even when all three sides are equal (edge case)', () => {
    expect(skipsShadowEdge(0.001, 0.001, 0.001)).toBe(true);
    expect(skipsShadowEdge(0.0011, 0.0011, 0.0011)).toBe(false);
  });

  it('keeps the exact relative threshold and rejects a collapsed edge (edge case)', () => {
    expect(skipsShadowEdge(500, 501, 1000)).toBe(false);
    expect(skipsShadowEdge(0, 0, 0)).toBe(true);
  });
});
