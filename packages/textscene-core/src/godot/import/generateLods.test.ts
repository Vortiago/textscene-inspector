import { describe, expect, it } from 'vitest';
import { generateLods, type LodSourceSurface } from './generateLods';

/** A grid of `cells` by `cells` quads over a bumpy height field, in Godot's clockwise winding. */
function bumpyGrid(cells: number): LodSourceSurface {
  const side = cells + 1;
  const positions = new Float32Array(side * side * 3);
  for (let row = 0; row < side; row++) {
    for (let column = 0; column < side; column++) {
      const at = (row * side + column) * 3;
      positions[at] = column;
      positions[at + 1] = Math.sin(column * 0.7) * Math.cos(row * 0.5);
      positions[at + 2] = row;
    }
  }
  const indices: number[] = [];
  for (let row = 0; row < cells; row++) {
    for (let column = 0; column < cells; column++) {
      const corner = row * side + column;
      indices.push(corner, corner + 1, corner + side, corner + 1, corner + side + 1, corner + side);
    }
  }
  return { positions, indices, isDeformable: false };
}

describe('generateLods', () => {
  it('gives each LOD fewer indices than the one before, and no smaller error', () => {
    const lods = generateLods(bumpyGrid(16), 20);

    expect(lods.length).toBeGreaterThan(1);
    for (let i = 1; i < lods.length; i++) {
      expect(lods[i]!.indices.length).toBeLessThan(lods[i - 1]!.indices.length);
      expect(lods[i]!.distance).toBeGreaterThanOrEqual(lods[i - 1]!.distance);
    }
  });

  it('gives a surface with no indices no LODs', () => {
    expect(generateLods({ ...bumpyGrid(1), indices: [] }, 20)).toEqual([]);
  });

  it('refuses indices that are not whole triangles', () => {
    expect(() => generateLods({ ...bumpyGrid(1), indices: [0, 1, 2, 3] }, 20)).toThrow(/multiple of 3/);
  });
});
