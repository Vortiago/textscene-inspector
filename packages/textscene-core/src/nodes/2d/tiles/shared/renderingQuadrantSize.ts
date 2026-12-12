/** The `rendering_quadrant_size` a `.tscn` value leaves on a TileMapLayer or a TileMap. */

import { intOr } from '../../../../parser/valueParsers';
import { TILE_MAP_LAYER_DEFAULT_RENDERING_QUADRANT_SIZE } from '../../../../godot/scene/tileMapLayer.js';

/**
 * `set_rendering_quadrant_size` refuses a size below 1 (`tile_map_layer.cpp:3373`,
 * `tile_map.cpp:224`), so the size it held before stays.
 */
export function renderingQuadrantSizeOr(
  value: string | undefined,
  current: number = TILE_MAP_LAYER_DEFAULT_RENDERING_QUADRANT_SIZE
): number {
  const size = intOr(value, current);
  return size >= 1 ? size : current;
}
