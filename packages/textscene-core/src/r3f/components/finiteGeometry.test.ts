import { describe, expect, it } from 'vitest';
import { FLOATS_PER_TRIANGLE } from '../../godot/math/vector.js';
import { finiteGeometry } from './finiteGeometry';

const FINITE = [0, 0, 0, 1, 0, 0, 0, 1, 0];
const SPOILT = [0, 0, 0, 1, NaN, 0, 0, 1, 0];
const FAR = [5, 5, 5, 6, 5, 5, 5, 6, 5];

const triangles = (...soup: number[][]) => new Float32Array(soup.flat());

describe('finiteGeometry', () => {
  it('holds the arrays it got when every vertex is finite', () => {
    const [positions, colors] = [triangles(FINITE, FAR), triangles(FAR, FINITE)];
    const geometry = finiteGeometry(positions, FLOATS_PER_TRIANGLE, colors)!;
    expect(geometry.getAttribute('position').array).toBe(positions);
    expect(geometry.getAttribute('color').array).toBe(colors);
  });

  it('leaves out a whole triangle for one NaN vertex, with its colours', () => {
    const colors = triangles(FAR, FINITE, FINITE);
    const geometry = finiteGeometry(triangles(FINITE, SPOILT, FAR), FLOATS_PER_TRIANGLE, colors)!;
    expect(geometry.getAttribute('position').array).toEqual(triangles(FINITE, FAR));
    expect(geometry.getAttribute('color').array).toEqual(triangles(FAR, FINITE));
  });

  it('has no colours without the array', () => {
    expect(finiteGeometry(triangles(FINITE), FLOATS_PER_TRIANGLE)!.hasAttribute('color')).toBe(false);
  });

  it('is null for a lone triangle that has an infinite vertex, and for no triangle', () => {
    const infinite = triangles(SPOILT.map((value) => (Number.isNaN(value) ? Infinity : value)));
    expect(finiteGeometry(infinite, FLOATS_PER_TRIANGLE)).toBeNull();
    expect(finiteGeometry(triangles(), FLOATS_PER_TRIANGLE)).toBeNull();
  });
});
