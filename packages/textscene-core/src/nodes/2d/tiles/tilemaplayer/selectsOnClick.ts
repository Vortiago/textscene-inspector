import type { ClickedItem, SelectsOnClick } from '../../../../r3f/editRect/selectsOnClick';
import { perObject } from '@textscene/utils/perObject';
import { INVALID_SOURCE } from '../../../../godot/scene/tileSet';
import { localToMapCell } from '../../../../resources/tileset/tilePlacement';
import { TILE_SET } from '../../../../resources/tileset/kind';
import type { TscnNode } from '../../../../parser/types';
import type { TileMapLayerProperties } from './types';

/** The cell holds the id of its source. An empty cell is absent, as `get_cell_source_id` answers for it. */
const sourceIdsOf = perObject((node: TscnNode): ReadonlyMap<string, number> => {
  const { cells } = node.properties as TileMapLayerProperties;
  return new Map((cells ?? []).map(({ coords, sourceId }) => [`${coords.x},${coords.y}`, sourceId]));
});

/** tile_map_layer.cpp:2328-2330. A source id the tile set lacks still counts, as in Godot. */
export const tileMapLayerSelectsOnClick: SelectsOnClick = ({ node, resourceOf }: ClickedItem, local) => {
  const tileSet = resourceOf((node.properties as TileMapLayerProperties).tile_set, TILE_SET);
  if (!tileSet) return false;
  const { x, y } = localToMapCell(tileSet, local);
  return (sourceIdsOf(node).get(`${x},${y}`) ?? INVALID_SOURCE) !== INVALID_SOURCE;
};
