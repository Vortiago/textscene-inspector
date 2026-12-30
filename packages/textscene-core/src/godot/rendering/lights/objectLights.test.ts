import { describe, expect, it } from 'vitest';
import { objectLightScore, ObjectLights, PairingBounds } from './objectLights.js';

/** The lights an object keeps when each index of `scores` is offered in turn. */
function kept(scores: readonly number[]): number[] {
  const lights = new ObjectLights();
  scores.forEach((score, light) => lights.offer(light, score));
  return [...lights.lights.subarray(0, lights.count)];
}

const boxAt = (x: number, y: number, z: number, half = 1) => ({
  min: { x: x - half, y: y - half, z: z - half },
  max: { x: x + half, y: y + half, z: z + half },
});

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

describe('PairingBounds', () => {
  it('meets a box that reaches into the object on each axis', () => {
    const first = new PairingBounds().set(boxAt(0, 0, 0));
    const second = new PairingBounds().set(boxAt(0.5, 0.5, 0.5));
    expect(first.overlaps(second)).toBe(true);
  });

  it.each([
    ['x', boxAt(3, 0, 0)],
    ['y', boxAt(0, 3, 0)],
    ['z', boxAt(0, 0, 3)],
  ])('misses a box past the object on %s, on either side', (_, box) => {
    const object = new PairingBounds().set(boxAt(0, 0, 0));
    const outside = new PairingBounds().set(box);
    expect([object.overlaps(outside), outside.overlaps(object)]).toEqual([false, false]);
  });

  it('detects no overlap when two boxes touch after a move', () => {
    const box = boxAt(1, 0, 0);
    const object = new PairingBounds().set(boxAt(0, 0, 0));
    const light = new PairingBounds().set(box);
    box.min.x = 1;
    expect(object.overlaps(light)).toBe(true);
    light.set(box);
    expect([object.overlaps(light), light.overlaps(object)]).toEqual([false, false]);
  });

  it('adds the stored size to the position in single precision', () => {
    const first = new PairingBounds().set({ min: { x: -1.1, y: 0, z: 0 }, max: { x: 0.1, y: 1, z: 1 } });
    const touching = { min: { x: 0.1, y: 0, z: 0 }, max: { x: 1, y: 1, z: 1 } };
    const second = new PairingBounds().set(touching);
    expect(first.overlaps(second)).toBe(true);
    touching.min.x = 0.10000003;
    expect(first.overlaps(second.set(touching))).toBe(false);
  });

  it('meets every box with a box of no bounds (edge case)', () => {
    const unlimited = new PairingBounds().set(boxAt(0, 0, 0, Infinity));
    const other = new PairingBounds().set(boxAt(0, 0, 0));
    expect([unlimited.overlaps(other), other.overlaps(unlimited)]).toEqual([true, true]);
  });
});

describe('objectLightScore', () => {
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
