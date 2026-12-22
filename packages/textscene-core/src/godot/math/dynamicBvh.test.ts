import { describe, expect, it } from 'vitest';
import { DynamicBvh } from './dynamicBvh.js';

type Cube = readonly [x: number, y: number, z: number, half?: number];

/** The `cubes`, each of half size 1 or its own, inserted in turn, in the order their pairs take. */
function orderOf(cubes: readonly Cube[]): number[] {
  const tree = new DynamicBvh();
  for (const [x, y, z, half = 1] of cubes)
    tree.insert({ x: x - half, y: y - half, z: z - half }, { x: x + half, y: y + half, z: z + half });
  const ranks: number[] = [];
  tree.writeRanks(ranks);
  return cubes.map((_, box) => box).sort((a, b) => ranks[a]! - ranks[b]!);
}

/** The preview sun, then nine lamps in a ring, the last in the scene first. */
const SUN_AND_RING: readonly Cube[] = [
  [0, 0, 0, 0],
  [1.6853, 1.2, -1.4141, 3],
  [0.382, 1.2, -2.1666, 3],
  [-1.1, 1.2, -1.9053, 3],
  [-2.0673, 1.2, -0.7524, 3],
  [-2.0673, 1.2, 0.7524, 3],
  [-1.1, 1.2, 1.9053, 3],
  [0.382, 1.2, 2.1666, 3],
  [1.6853, 1.2, 1.4141, 3],
  [2.2, 1.2, 0, 3],
];

describe('DynamicBvh', () => {
  it('lists a box right after the box it joins', () => {
    expect(
      orderOf([
        [0, 0, 0],
        [10, 0, 0],
        [1, 0, 0],
      ])
    ).toEqual([0, 2, 1]);
  });

  it('joins the second of two boxes that lie as near', () => {
    expect(
      orderOf([
        [-5, 0, 0],
        [5, 0, 0],
        [0, 0, 0],
      ])
    ).toEqual([0, 1, 2]);
  });

  it('measures how near a box lies by the sum over the axes', () => {
    expect(
      orderOf([
        [4, 4, 0],
        [0, 0, 6],
        [0, 0, 0],
      ])
    ).toEqual([0, 1, 2]);
    expect(
      orderOf([
        [4, 0, 0],
        [0, 4, 4],
        [0, 0, 0],
      ])
    ).toEqual([0, 2, 1]);
  });

  it('goes down to the nearest branch, not to the nearest box', () => {
    // The box at 10 lies nearest 18, but its branch from -1 to 11 has its centre at 5.
    expect(
      orderOf([
        [0, 0, 0],
        [30, 0, 0],
        [10, 0, 0],
        [18, 0, 0],
      ])
    ).toEqual([0, 2, 1, 3]);
  });

  it('measures in single precision', () => {
    expect(
      orderOf([
        [0.3, 0, 0, 0],
        [-0.30000001192092896, 0, 0, 0],
        [0, 0, 0, 0],
      ])
    ).toEqual([0, 1, 2]);
  });

  it('orders a ring of equal lamps round a sun', () => {
    expect(orderOf(SUN_AND_RING)).toEqual([0, 5, 6, 7, 8, 1, 9, 2, 3, 4]);
  });

  it('holds nothing after a clear', () => {
    const tree = new DynamicBvh();
    const corner = { x: 0, y: 0, z: 0 };
    const ranks: number[] = [];
    tree.insert(corner, corner);
    tree.clear();
    tree.writeRanks(ranks);
    expect(ranks).toEqual([]);
    tree.insert(corner, corner);
    tree.writeRanks(ranks);
    expect(ranks).toEqual([0]);
  });
});
