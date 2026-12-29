import type { Vector2 } from '../../godot/math/vector.js';
import {
  TILE_TRANSFORM_FLIP_H,
  TILE_TRANSFORM_FLIP_V,
  TILE_TRANSFORM_TRANSPOSE,
} from '../../godot/scene/tileSet.js';

// tile_set.cpp:6672
/** @canonical A point of a tile under the flip and transpose bits of a cell's alternative id */
export function transformedTilePoint({ x, y }: Vector2, alternativeId: number): Vector2 {
  const isTransposed = (alternativeId & TILE_TRANSFORM_TRANSPOSE) !== 0;
  const along = isTransposed ? y : x;
  const down = isTransposed ? x : y;
  return {
    x: alternativeId & TILE_TRANSFORM_FLIP_H ? -along : along,
    y: alternativeId & TILE_TRANSFORM_FLIP_V ? -down : down,
  };
}
