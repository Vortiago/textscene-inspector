/** The cells of a tile layer that Godot draws, each with the source, tile and tile data it draws with. */

import type { PlacedCell } from '../../nodes/2d/tiles/shared/tileData';
import type { ImageSize } from '../formats/image/imagePixels';
import { atlasAtSize } from './decode';
import { atlasFrameCount, atlasGridSize } from './paddedAtlas';
import {
  alternativeNoTransform,
  type AlternativeTileModel,
  type AtlasSourceModel,
  type AtlasTileModel,
  type TileSetModel,
} from './types';

/** A placed cell whose source, tile and alternative all exist, with the three it names. */
export interface DrawableCell extends PlacedCell {
  source: AtlasSourceModel;
  tile: AtlasTileModel;
  /** The alternative's `TileData`, looked up with the transform bits cleared. */
  tileData: AlternativeTileModel;
}

/**
 * The cells Godot draws, in the order given. `_rendering_quadrants_update_cell` places a cell in no
 * quadrant unless its source, tile and alternative exist (`tile_map_layer.cpp:527-531`).
 */
export function drawableCells(
  model: Pick<TileSetModel, 'sources'>,
  cells: readonly PlacedCell[]
): DrawableCell[] {
  const drawable: DrawableCell[] = [];
  for (const cell of cells) {
    const source = model.sources.get(cell.sourceId);
    const tile = source?.tiles.get(`${cell.atlasCoords.x}:${cell.atlasCoords.y}`);
    const tileData = tile?.alternatives.get(alternativeNoTransform(cell.alternativeId));
    if (source && tile && tileData) drawable.push({ ...cell, source, tile, tileData });
  }
  return drawable;
}

// tile_map_layer.cpp:2680-2683
/** The cells that draw at the loaded texture size, each with the tile and frames resolved at that size. */
export function cellsInAtlasGrid(
  cells: readonly DrawableCell[],
  source: AtlasSourceModel,
  textureSize: ImageSize
): readonly DrawableCell[] {
  const resolved = atlasAtSize(source, textureSize);
  const grid = atlasGridSize(source, textureSize);
  const placed: DrawableCell[] = [];
  for (const original of cells) {
    const { x, y } = original.atlasCoords;
    if (x >= grid.x || y >= grid.y) continue;
    const tile = resolved === source ? original.tile : resolved.tiles.get(`${x}:${y}`);
    if (!tile) continue;
    const cell = resolved === source ? original : { ...original, source: resolved, tile };
    const count = atlasFrameCount(tile, cell.atlasCoords, grid);
    if (count === 0) continue;
    if (tile.animation && count === 1) {
      placed.push({ ...cell, tile: { ...tile, animation: null } });
    } else {
      placed.push(cell);
    }
  }
  return placed;
}
