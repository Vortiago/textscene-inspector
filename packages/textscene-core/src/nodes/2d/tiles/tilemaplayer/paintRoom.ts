import type { TscnNode } from '../../../../parser/types';
import type { PaintRoom } from '../../../../r3f/canvasItemPass/paintRoom';
import type { TileMapLayerProperties } from './types';

export const tileMapLayerPaintRoom: PaintRoom = { reservesTail: drawsAfterChildren };

/** The TileMap of a layer draws the layer's scene tiles, so only the rows of such a layer need room. */
// tile_map_layer.cpp:1646
function drawsAfterChildren(node: TscnNode): boolean {
  const { drawsSceneTiles, y_sort_enabled: ySorted } = node.properties as Partial<TileMapLayerProperties>;
  return drawsSceneTiles !== false || ySorted === true;
}
