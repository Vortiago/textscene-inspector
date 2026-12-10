import { describe, expect, it } from 'vitest';
import { godotConePenumbra } from './godotLightAttenuation';

/** The cone exponent the patched chunk reads from a light `angle` radians wide. */
function carriedExponent(angle: number, angleAttenuation: number): number {
  const cosine = Math.cos(angle * (1 - godotConePenumbra(angle, angleAttenuation)));
  return -cosine / Math.sqrt(1 - cosine * cosine);
}

describe('godotConePenumbra', () => {
  it('carries the inverse of spot_angle_attenuation as the cone exponent', () => {
    expect(carriedExponent(Math.PI / 4, 2)).toBeCloseTo(0.5, 10);
    expect(carriedExponent(0.1, 0.25)).toBeCloseTo(4, 8);
  });

  it('carries a negative exponent (edge case)', () => {
    expect(carriedExponent(Math.PI / 4, -2)).toBeCloseTo(-0.5, 10);
  });

  it("carries a zero attenuation's infinite exponent as a cosine of -1 (edge case)", () => {
    const angle = Math.PI / 4;
    expect(Math.cos(angle * (1 - godotConePenumbra(angle, 0)))).toBeCloseTo(-1, 10);
  });

  it('gives a cone of no width no penumbra (edge case)', () => {
    expect(godotConePenumbra(0, 1)).toBe(0);
  });
});
