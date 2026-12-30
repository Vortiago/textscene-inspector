import { describe, expect, it } from 'vitest';
import { anyPerpendicularNormal, planeDistanceTo } from './plane.js';

describe('planeDistanceTo', () => {
  it('gives a positive distance above the plane and a negative one below it', () => {
    const plane = { normal: { x: 0, y: 1, z: 0 }, d: 2 };

    expect(planeDistanceTo(plane, { x: 7, y: 5, z: -1 })).toBe(3);
    expect(planeDistanceTo(plane, { x: 7, y: -1, z: -1 })).toBe(-3);
  });

  it('gives NaN for a NaN point', () => {
    expect(planeDistanceTo({ normal: { x: 1, y: 0, z: 0 }, d: 0 }, { x: NaN, y: 0, z: 0 })).toBeNaN();
  });
});

describe('anyPerpendicularNormal', () => {
  it('leans on the x axis for a normal away from it', () => {
    expect(anyPerpendicularNormal({ x: 0, y: 1, z: 0 })).toEqual({ x: 1, y: 0, z: 0 });
  });

  it('leans on the y axis for a normal along the x axis', () => {
    expect(anyPerpendicularNormal({ x: -1, y: 0, z: 0 })).toEqual({ x: 0, y: 1, z: 0 });
  });

  it('compares the normal as a float, so one that rounds to the limit still leans on the x axis', () => {
    const { x, y } = anyPerpendicularNormal({ x: 0.99000001, y: 0.14, z: 0 });
    expect(Math.abs(x)).toBeLessThan(Math.abs(y));
    expect(x).toBeGreaterThan(0);
  });

  it('gives the x axis for a zero normal', () => {
    expect(anyPerpendicularNormal({ x: 0, y: 0, z: 0 })).toEqual({ x: 1, y: 0, z: 0 });
  });
});
