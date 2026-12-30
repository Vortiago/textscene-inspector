import { perObject } from '@textscene/utils/perObject';
import type { Rect2 } from '../../godot/math/rect2';
import type { Vector2 } from '../../godot/math/vector';
import type { DrawableCell } from '../../resources/tileset/drawableCell';
import { paddedTileRegion } from '../../resources/tileset/paddedAtlas';
import { mapToLocalPx } from '../../resources/tileset/tilePlacement';
import {
  atlasFrameCoords,
  atlasTileRegion,
  tileDrawInfo,
  type AtlasSourceModel,
  type AtlasTileModel,
  type TileDrawInfo,
  type TileGrid,
  type TileSetModel,
} from '../../resources/tileset/types';
import { TILE_MAP_LAYER_FP_ADJUST } from '../../godot/scene/tileMapLayer';
import type { AtlasCellRects } from '../../resources/useTexture2D';
import { sameData } from '../../utils/sameData';
import { atlasRectRegion, type CanvasRectRegion, type CanvasShaderCommand } from './canvasCommands';

/** What the tile draw reads from the layer's TileSet. */
export type TileSetDraw = TileGrid & Pick<TileSetModel, 'usesUvClipping'>;

/** tile_map_layer.cpp:384 */
export function tileRectCommands(
  cells: readonly DrawableCell[],
  tileSet: TileSetDraw,
  itemOrigin: Vector2
): Extract<CanvasShaderCommand, { kind: 'rect' }>[] {
  return cells.map((cell) => {
    const drawn = tileDrawInfo(cell.source, cell);
    const region = drawn.regionPx;
    const local = mapToLocalPx(tileSet, cell.coords);
    const position = { x: local.x - itemOrigin.x, y: local.y - itemOrigin.y };
    return {
      kind: 'rect',
      region: {
        rect: transformedDestRect(drawn, position, { x: region.width, y: region.height }),
        source: sourceRect(cell, cell.atlasCoords, region),
        clipUv: tileSet.usesUvClipping,
        transpose: drawn.orientation.transpose,
      },
      modulate: cell.tileData.modulate,
    };
  });
}

function sourceRect(cell: DrawableCell, coords: Vector2, region: TileDrawInfo['regionPx']): Rect2 {
  const runtime = cell.source.usesTexturePadding ? paddedTileRegion(cell.source, coords, region) : region;
  return { x: runtime.x, y: runtime.y, w: runtime.width, h: runtime.height };
}

type FrameRegions = readonly (CanvasRectRegion | null)[];

// Each quadrant reads its own crop object. Share equal rectangles without holding the sheet texture.
const sharedCrop = perObject((_source: AtlasSourceModel) => {
  let current: AtlasCellRects | undefined;
  return perObject(({ cell, region, filterClip, sheetSize, defaultSourceSize }: AtlasCellRects) => {
    const crop = { cell, region, filterClip, sheetSize, defaultSourceSize };
    if (current && sameData(current, crop)) return current;
    current = crop;
    return crop;
  });
});

const variantsOf = perObject((_sheet: AtlasSourceModel | AtlasCellRects) =>
  perObject((_tile: AtlasTileModel) => new Map<string, FrameRegions>())
);

// A crop changes the destination by the same offset at every placement of this tile and orientation.
export function tileFrameRegions(
  cell: DrawableCell,
  first: CanvasRectRegion,
  atlas?: AtlasCellRects
): FrameRegions {
  const { tile } = cell;
  const sheet = atlas ? sharedCrop(cell.source)(atlas) : cell.source;
  const variants = variantsOf(sheet)(tile);
  const key = `${first.rect.w}:${first.rect.h}:${first.transpose}:${first.clipUv}`;
  const existing = variants.get(key);
  if (existing) return existing;
  const count = tile.animation?.durations.length ?? 1;
  const rect = { x: 0, y: 0, w: first.rect.w, h: first.rect.h };
  const opening = { ...first, rect };
  const frames = [atlas ? atlasRectRegion(opening, atlas) : opening];
  for (let frame = 1; frame < count; frame++) {
    const coords = atlasFrameCoords(cell.atlasCoords, tile, frame);
    const source = sourceRect(cell, coords, atlasTileRegion(cell.source, coords, tile.sizeInAtlas));
    const region = { ...first, rect, source };
    frames.push(atlas ? atlasRectRegion(region, atlas) : region);
  }
  variants.set(key, frames);
  return frames;
}

/** `compute_transformed_tile_dest_rect` (`tile_map_layer.cpp:2727-2775`), the size left untransposed. */
function transformedDestRect(
  { orientation: { flipH, flipV, transpose }, centreOffset }: TileDrawInfo,
  position: Vector2,
  size: Vector2
): Rect2 {
  const w = size.x + TILE_MAP_LAYER_FP_ADJUST;
  const h = size.y + TILE_MAP_LAYER_FP_ADJUST;
  const placed = transpose ? { x: h, y: w } : { x: w, y: h };
  const x = -0.5 * placed.x + centreOffset.x + position.x;
  const y = -0.5 * placed.y + centreOffset.y + position.y;
  return { x, y, w: flipH ? -w : w, h: flipV ? -h : h };
}
