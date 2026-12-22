import { describe, expect, it } from 'vitest';
import { objectLightScore, ObjectLights } from './objectLights.js';

/** The lights an object keeps when each index of `scores` is offered in turn. */
function kept(scores: readonly number[]): number[] {
  const lights = new ObjectLights();
  scores.forEach((score, light) => lights.offer(light, score));
  return [...lights.lights.subarray(0, lights.count)];
}

describe('ObjectLights', () => {
  it('keeps every light in order up to 8', () => {
    expect(kept([5, 1, 3])).toEqual([0, 1, 2]);
  });

  it('gives a ninth light with a better score the slot of the worst', () => {
    expect(kept([1, 2, 9, 4, 5, 6, 7, 8, 3])).toEqual([0, 1, 8, 3, 4, 5, 6, 7]);
  });

  it('drops a ninth light with a worse score', () => {
    expect(kept([1, 2, 3, 4, 5, 6, 7, 8, 9])).toEqual([0, 1, 2, 3, 4, 5, 6, 7]);
  });

  it('keeps the first of nine equal lights (edge case)', () => {
    expect(kept([1, 1, 1, 1, 1, 1, 1, 1, 1])).toEqual([0, 1, 2, 3, 4, 5, 6, 7]);
  });

  it('replaces the last slot of the equal worst lights (edge case)', () => {
    expect(kept([2, 2, 2, 2, 2, 2, 2, 2, 1])).toEqual([0, 1, 2, 3, 4, 5, 6, 8]);
  });

  it('compares scores in 32 bits, as Godot stores them (edge case)', () => {
    expect(kept([1, 1, 1, 1, 1, 1, 1, 1, 1 - 1e-12])).toEqual([0, 1, 2, 3, 4, 5, 6, 7]);
  });

  it('starts over after a clear', () => {
    const lights = new ObjectLights();
    lights.offer(3, 1);
    lights.clear();
    lights.offer(7, 2);

    expect([lights.count, lights.lights[0]]).toEqual([1, 7]);
  });
});

describe('objectLightScore', () => {
  const boxAt = (x: number, y: number, z: number, half = 1) => ({
    min: { x: x - half, y: y - half, z: z - half },
    max: { x: x + half, y: y + half, z: z + half },
  });
  const OBJECT = boxAt(0, 0, 0);

  it('grows with the distance between the centres and shrinks with the range and the energy', () => {
    expect(objectLightScore(OBJECT, boxAt(2, 4, 4, 3), 3, 2)).toBe(1);
  });

  it('floors the product of range and energy at 0.01 (edge case)', () => {
    expect(objectLightScore(OBJECT, boxAt(1, 0, 0), 5, 0)).toBeCloseTo(100, 4);
  });

  it('multiplies the range and the energy as 32-bit floats, as Godot stores them (edge case)', () => {
    const scoreOf = (range: number, energy: number) =>
      Math.fround(objectLightScore(OBJECT, boxAt(1, 0, 0), range, energy));
    expect(scoreOf(0.1, 0.9)).toBeGreaterThan(scoreOf(0.3, 0.3));
  });

  it('parts two mirrored lights by how their boxes round, as Godot does (edge case)', () => {
    const near = objectLightScore(OBJECT, boxAt(-1.1, 1.2, 1.9053, 3), 3, 1);
    const far = objectLightScore(OBJECT, boxAt(-1.1, 1.2, -1.9053, 3), 3, 1);
    expect(Math.fround(near)).toBeLessThan(Math.fround(far));
  });
});
