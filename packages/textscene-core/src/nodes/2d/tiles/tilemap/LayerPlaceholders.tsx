/**
 * The scene tile placeholder discs of each TileMap layer, tinted by the layer's own `modulate`
 * (a TileMap layer is a child canvas item of the TileMap, `scene/2d/tile_map.cpp`).
 */

import { useMemo } from 'react';
import { multiplyModulate } from '../../../../r3f/canvasItemModulate';
import type { Rgba } from '../../../../godot/math/math';
import type { SceneTileCell } from '../../../../resources/tileset/sceneTileCells';
import type { TileSetModel } from '../../../../resources/tileset/types';
import { ScenePlaceholders } from '../shared/ScenePlaceholders';
import type { TileMapLayerData } from './types';

interface LayerPlaceholdersProps {
  grid: TileSetModel;
  layers: readonly TileMapLayerData[];
  /** The placeholder tiles of every layer. A tile belongs to the layer whose cells hold its cell. */
  tiles: readonly SceneTileCell[];
  /** The TileMap's inherited modulate. */
  modulate: Rgba;
}

/** The tiles each layer's cells hold, in tile order. */
function tilesOfEachLayer(
  layers: readonly TileMapLayerData[],
  tiles: readonly SceneTileCell[]
): (readonly SceneTileCell[])[] {
  // Most TileMaps have no scene tile, and a layer may hold 100,000 cells.
  if (tiles.length === 0) return layers.map(() => tiles);
  const layersOfCell = new Map(tiles.map((tile) => [tile.cell, new Set<number>()]));
  layers.forEach((layer, index) => {
    for (const cell of layer.cells ?? []) layersOfCell.get(cell)?.add(index);
  });
  const tilesByLayer: SceneTileCell[][] = layers.map(() => []);
  for (const tile of tiles) {
    for (const index of layersOfCell.get(tile.cell)!) tilesByLayer[index]!.push(tile);
  }
  return tilesByLayer;
}

export function LayerPlaceholders({ grid, layers, tiles, modulate }: LayerPlaceholdersProps) {
  const tilesByLayer = useMemo(() => tilesOfEachLayer(layers, tiles), [layers, tiles]);
  return layers.map((layer, index) => (
    <ScenePlaceholders
      key={index}
      grid={grid}
      tiles={tilesByLayer[index]!}
      modulate={layer.modulate ? multiplyModulate(modulate, layer.modulate) : modulate}
    />
  ));
}
