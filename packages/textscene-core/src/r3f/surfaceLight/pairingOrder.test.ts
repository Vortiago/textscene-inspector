import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { lightAt } from '../../shaders/spatial/positionalLights.testkit.js';
import type { PositionalLight } from '../../shaders/spatial/positionalLights.js';
import type { Writable } from '../../utils/writable.js';
import { countBefore, rankRows } from './pairingOrder.js';

/** Nine lamps in a ring, whose boxes no two lie as near. */
const RING = [
  [2.2, 1.2, 0],
  [1.6853, 1.2, 1.4141],
  [0.382, 1.2, 2.1666],
  [-1.1, 1.2, 1.9053],
  [-2.0673, 1.2, 0.7524],
  [-2.0673, 1.2, -0.7524],
  [-1.1, 1.2, -1.9053],
  [0.382, 1.2, -2.1666],
  [1.6853, 1.2, -1.4141],
] as const;

/** The lamps in the order an object before them all pairs with them, where `suns` end the scene. */
function rankedRing(suns: readonly THREE.DirectionalLight[] = []): number[] {
  const rows: Writable<PositionalLight>[] = RING.map(([x, y, z]) => lightAt(x, y, z, { range: 3 }));
  rankRows(rows, [...RING.map(() => new THREE.PointLight()), ...suns]);
  return RING.map((_, index) => index).sort((a, b) => rows[a]!.pairingRank! - rows[b]!.pairingRank!);
}

describe('rankRows', () => {
  it('ranks the lamps by the tree they enter last in the scene first', () => {
    expect(rankedRing()).toEqual([8, 1, 0, 7, 6, 5, 4, 3, 2]);
  });

  it('gives a sun a place in the tree, which moves the lamps after it', () => {
    expect(rankedRing([new THREE.DirectionalLight()])).toEqual([4, 3, 2, 1, 8, 0, 7, 6, 5]);
  });

  it('ranks nothing in a scene with no light (edge case)', () => {
    expect(() => rankRows([], [])).not.toThrow();
  });
});

describe('countBefore', () => {
  /** root > (first, group > (inside, below), last) */
  const root = new THREE.Group();
  const [first, group, inside, below, last] = Array.from({ length: 5 }, () => new THREE.PointLight());
  root.add(first!, group!, last!);
  group!.add(inside!, below!);

  /** The count of each object of `root`, in scene order, where `lights` light it. */
  function countsWith(lights: readonly THREE.Light[]) {
    const counts = new WeakMap<THREE.Object3D, number>();
    countBefore(lights, root, counts);
    return [first!, group!, inside!, below!, last!].map((object) => counts.get(object));
  }

  it('counts the lights a walk of the scene meets before each object', () => {
    expect(countsWith([first!, inside!, last!])).toEqual([0, 1, 1, 2, 2]);
  });

  it('counts a parent light before its children', () => {
    expect(countsWith([group!])).toEqual([0, 0, 1, 1, 1]);
  });

  it('counts none in a scene with no light (edge case)', () => {
    expect(countsWith([])).toEqual([0, 0, 0, 0, 0]);
  });
});
