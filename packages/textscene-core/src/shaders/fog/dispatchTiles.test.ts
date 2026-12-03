import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { dispatchTiles } from './dispatchTiles';

const GRID = new THREE.Vector3(8, 6, 5);
const ACROSS = 3;

describe('dispatchTiles', () => {
  it("covers the dispatch's froxels in each layer's tile of the atlas", () => {
    const tiles = dispatchTiles(GRID, ACROSS, new THREE.Vector3(1, 2, 2), new THREE.Vector3(4, 3, 2));
    expect(tiles).toEqual([
      { x: 2 * 8 + 1, y: 2, width: 4, height: 3 },
      { x: 1, y: 6 + 2, width: 4, height: 3 },
    ]);
  });

  it('stops the dispatch at the edge of the grid (edge case)', () => {
    const tiles = dispatchTiles(GRID, ACROSS, new THREE.Vector3(6, 4, 4), new THREE.Vector3(4, 4, 4));
    expect(tiles).toEqual([{ x: 8 + 6, y: 6 + 4, width: 2, height: 2 }]);
  });

  it('covers nothing for a dispatch outside the grid (edge case)', () => {
    expect(dispatchTiles(GRID, ACROSS, new THREE.Vector3(9, 0, 0), new THREE.Vector3(4, 4, 4))).toEqual([]);
  });
});
