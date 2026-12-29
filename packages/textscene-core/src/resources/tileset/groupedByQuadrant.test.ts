import { describe, expect, it } from 'vitest';
import type { Vector2 } from '../../godot/math/vector';
import { groupedByQuadrant } from './groupedByQuadrant';

const quadrantsOf = (cells: Vector2[], size: number) => groupedByQuadrant(cells, (cell) => cell, size);

describe('groupedByQuadrant', () => {
  it('groups in the order the quadrants first appear, each in the order given', () => {
    const [a, b, c] = [
      { x: 17, y: 0 },
      { x: 15, y: 15 },
      { x: 16, y: 3 },
    ];
    expect(quadrantsOf([a!, b!, c!], 16)).toEqual([
      { coords: { x: 1, y: 0 }, items: [a, c] },
      { coords: { x: 0, y: 0 }, items: [b] },
    ]);
  });

  it.each([
    [{ x: -1, y: -17 }, 16, { x: -1, y: -2 }],
    [{ x: -3, y: 4 }, 1, { x: -3, y: 4 }],
  ])('rounds cell %o down in quadrants of %i', (cell, size, coords) => {
    expect(quadrantsOf([cell], size)[0]!.coords).toEqual(coords);
  });

  it('gives no quadrant for no items', () => {
    expect(quadrantsOf([], 16)).toEqual([]);
  });
});
