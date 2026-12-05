import { describe, expect, it } from 'vitest';
import { IDENTITY_BASIS, type BasisComponents } from './basis.js';
import { basisRotateSh } from './basisRotateSh.js';

/** The nine real SH basis functions, in Godot's order (`scene_forward_clustered.glsl:1824-1832`). */
function shOf(x: number, y: number, z: number): number[] {
  return [1, y, z, x, x * y, y * z, 3 * z * z - 1, x * z, x * x - y * y];
}

/** Rows `(0, 0, 1)`, `(0, 1, 0)`, `(-1, 0, 0)`: a quarter turn about +Y. */
const QUARTER_Y: BasisComponents = [0, 0, 1, 0, 1, 0, -1, 0, 0];

/** A half turn about +Y. */
const HALF_Y: BasisComponents = [-1, 0, 0, 0, 1, 0, 0, 0, -1];

describe('Basis::rotate_sh (basis.cpp:923)', () => {
  it('leaves the values under the identity', () => {
    const values = [0.5, 0.1, -0.2, 0.3, 0.05, -0.04, 0.02, 0.07, -0.01];
    const rotated = [...values];
    basisRotateSh(IDENTITY_BASIS, rotated);

    rotated.forEach((value, index) => expect(value).toBeCloseTo(values[index]!, 6));
  });

  it('keeps L0 and turns the L1 bands with the basis', () => {
    const values = [0.7, 0, 0, 1, 0, 0, 0, 0, 0];
    basisRotateSh(QUARTER_Y, values);

    expect(values[0]).toBe(0.7);
    expect(values.slice(1, 4).map((value) => Math.round(value * 1e6) / 1e6)).toEqual([0, 1, 0]);
  });

  it('turns band 2 by two quarter turns as by one half turn', () => {
    const twice = shOf(0.6, 0, 0.8);
    basisRotateSh(QUARTER_Y, twice);
    basisRotateSh(QUARTER_Y, twice);
    const once = shOf(0.6, 0, 0.8);
    basisRotateSh(HALF_Y, once);

    twice.forEach((value, index) => expect(value).toBeCloseTo(once[index]!, 6));
  });
});
