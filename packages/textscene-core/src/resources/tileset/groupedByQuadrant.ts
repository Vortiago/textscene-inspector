import { groupedBy } from '@textscene/utils/byKey';
import type { Vector2 } from '../../godot/math/vector.js';

interface Quadrant<Item> {
  readonly coords: Vector2;
  /** In the order given. */
  readonly items: Item[];
}

/** @canonical The items in each square of `quadrantSize` cells, by the cell that `cellOf` gives an item */
export function groupedByQuadrant<Item>(
  items: readonly Item[],
  cellOf: (item: Item) => Vector2,
  quadrantSize: number
): Quadrant<Item>[] {
  const coordsOf = (item: Item) => quadrantCoords(cellOf(item), quadrantSize);
  const groups = groupedBy(items, (item) => {
    const { x, y } = coordsOf(item);
    return `${x},${y}`;
  });
  return [...groups.values()].map((group) => ({ coords: coordsOf(group[0]!), items: group }));
}

// tile_map_layer.cpp:53
const quadrantCoords = ({ x, y }: Vector2, quadrantSize: number): Vector2 => ({
  x: Math.floor(x / quadrantSize),
  y: Math.floor(y / quadrantSize),
});
