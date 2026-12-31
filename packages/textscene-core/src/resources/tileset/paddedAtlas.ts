import { vector2Equals, type Vector2 } from '../../godot/math/vector';
import type { ImageSize } from '../formats/image/imageSize';
import { emptyLike, type Pixels } from '../../utils/emptyLike';
import { frameBounds } from './atlasFrames';
import {
  atlasFrameCoords,
  atlasTileRegion,
  type AtlasSourceModel,
  type AtlasTileModel,
  type TileAnimation,
} from './types';

type AtlasGrid = Pick<AtlasSourceModel, 'margins' | 'separation' | 'textureRegionSize'>;
type PaddedAnimation = Pick<TileAnimation, 'columns' | 'separation'> & { count: number };

interface PaddedTile extends Pick<AtlasTileModel, 'sizeInAtlas' | 'frameReservation'> {
  animation?: PaddedAnimation;
}

/** The grid and frame reservations that determine the copied pixels. */
export type PaddedAtlasLayout = AtlasGrid & {
  /** The size of the diffuse, which gives the grid. A map can have another size. */
  readonly textureSize: ImageSize;
  readonly tiles: ReadonlyMap<string, PaddedTile>;
};

/** The cell padding on each side of a tile. */
const PADDING = 1;

// tile_set.cpp:5333-5345
/** `get_runtime_tile_texture_region` with padding: the tile's own `region` size, one texel into its cell. */
export function paddedTileRegion(
  source: Pick<AtlasSourceModel, 'textureRegionSize'>,
  atlasCoords: Vector2,
  region: { width: number; height: number }
): { x: number; y: number; width: number; height: number } {
  const { textureRegionSize: cell } = source;
  return {
    x: atlasCoords.x * (cell.x + 2 * PADDING) + PADDING,
    y: atlasCoords.y * (cell.y + 2 * PADDING) + PADDING,
    width: region.width,
    height: region.height,
  };
}

/** RGBA texels, the top row first: bytes, or half-float bits that keep a value above 1 as Godot does. */
export interface AtlasPixels {
  width: number;
  height: number;
  data: Pixels;
}

const CHANNELS_PER_TEXEL = 4;

interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** `tile_set.cpp:4729`: integer division truncates, as `Vector2i` does. */
export function atlasGridSize(source: AtlasGrid, textureSize: ImageSize): Vector2 {
  const { margins, separation, textureRegionSize: region } = source;
  const empty = { x: 0, y: 0 };
  if (region.x <= 0 || region.y <= 0) return empty;
  const validWidth = textureSize.width - margins.x;
  const validHeight = textureSize.height - margins.y;
  if (validWidth < region.x || validHeight < region.y) return empty;
  return {
    x: 1 + Math.trunc((validWidth - region.x) / (region.x + separation.x)),
    y: 1 + Math.trunc((validHeight - region.y) / (region.y + separation.y)),
  };
}

// tile_set.cpp:5637
export function paddedAtlasSize(source: AtlasGrid, textureSize: ImageSize): ImageSize {
  return paddedGridSize(source, atlasGridSize(source, textureSize));
}

function paddedGridSize(source: AtlasGrid, grid: Vector2): ImageSize {
  const cell = paddedCellSize(source);
  return { width: grid.x * cell.x, height: grid.y * cell.y };
}

/** A tile's cell in the padded atlas: its region with the padding on each side. */
function paddedCellSize({ textureRegionSize: region }: Pick<AtlasSourceModel, 'textureRegionSize'>): Vector2 {
  return { x: region.x + 2 * PADDING, y: region.y + 2 * PADDING };
}

// tile_set.cpp:5622-5670
export function paddedAtlasPixels(pixels: AtlasPixels, source: PaddedAtlasLayout): AtlasPixels {
  const grid = atlasGridSize(source, source.textureSize);
  const { width, height } = paddedGridSize(source, grid);
  const padded = { width, height, data: emptyLike(pixels.data, width * height * CHANNELS_PER_TEXEL) };
  for (const [key, tile] of source.tiles) {
    const [atlasX, atlasY] = key.split(':').map(Number) as [number, number];
    const start = { x: atlasX, y: atlasY };
    const count = atlasFrameCount(tile, start, grid);
    for (let frame = 0; frame < count; frame++) {
      const coords = atlasFrameCoords(start, tile, frame);
      const region = atlasTileRegion(source, coords, tile.sizeInAtlas);
      copyTileWithEdges(padded, pixels, region, paddedTileRegion(source, coords, region));
    }
  }
  return padded;
}

function frameCount(animation: TileAnimation | PaddedAnimation): number {
  return 'count' in animation ? animation.count : animation.durations.length;
}

// Later changes to margins or texture size do not invalidate an accepted reservation.
export function atlasFrameCount(
  tile: PaddedTile | Omit<AtlasTileModel, 'alternatives'>,
  start: Vector2,
  grid: Vector2
): number {
  const { animation, frameReservation, sizeInAtlas } = tile;
  if (frameReservation === 'refused') return 0;
  if (!animation) return 1;
  const count = frameCount(animation);
  if (frameReservation !== 'unchecked') return count;
  const rect = { x: start.x, y: start.y, w: sizeInAtlas.x, h: sizeInAtlas.y };
  const { columns, separation } = animation;
  const bounds = frameBounds({ rect, count, columns, separation });
  return bounds.x + bounds.w <= grid.x && bounds.y + bounds.h <= grid.y ? count : 1;
}

// tile_set.cpp:5640-5670, image.cpp:3106
function copyTileWithEdges(target: AtlasPixels, source: AtlasPixels, region: Rect, base: Vector2): void {
  const { x, y, width, height } = region;
  // Atlas coordinates and margins are non-negative. Each destination starts one texel inside its cell.
  const columns = Math.min(width, source.width - x, target.width - base.x);
  if (columns <= 0) return;
  const length = columns * CHANNELS_PER_TEXEL;
  const copyRight = columns === width && base.x + width < target.width;
  const end = Math.min(height + PADDING, target.height - base.y);
  for (let row = -PADDING; row < end; row++) {
    const sourceY = y + Math.max(0, Math.min(row, height - 1));
    if (sourceY >= source.height) return;
    const from = (sourceY * source.width + x) * CHANNELS_PER_TEXEL;
    const to = ((base.y + row) * target.width + base.x) * CHANNELS_PER_TEXEL;
    target.data.set(source.data.subarray(from, from + length), to);
    target.data.copyWithin(to - CHANNELS_PER_TEXEL, to, to + CHANNELS_PER_TEXEL);
    if (copyRight) target.data.copyWithin(to + length, to + length - CHANNELS_PER_TEXEL, to + length);
  }
}

/** The layout of `source` alone, which a worker job takes by structured clone. */
export function paddedAtlasLayout(source: AtlasSourceModel, textureSize: ImageSize): PaddedAtlasLayout {
  const { margins, separation, textureRegionSize } = source;
  const tiles = new Map<string, PaddedTile>();
  for (const [key, { sizeInAtlas, animation, frameReservation }] of source.tiles) {
    const tile: PaddedTile = { sizeInAtlas };
    if (frameReservation) tile.frameReservation = frameReservation;
    if (animation) {
      const { columns, separation, durations } = animation;
      tile.animation = { columns, separation, count: durations.length };
    }
    tiles.set(key, tile);
  }
  const { width, height } = textureSize;
  return { margins, separation, textureRegionSize, textureSize: { width, height }, tiles };
}

function sameGrid(a: AtlasGrid, b: AtlasGrid): boolean {
  return (
    vector2Equals(a.margins, b.margins) &&
    vector2Equals(a.separation, b.separation) &&
    vector2Equals(a.textureRegionSize, b.textureRegionSize)
  );
}

function sameFrames(a: PaddedTile | AtlasTileModel, b: AtlasTileModel): boolean {
  if (a.frameReservation !== b.frameReservation) return false;
  const left = a.animation;
  const right = b.animation;
  if (!left || !right) return !left && !right;
  return (
    frameCount(left) === right.durations.length &&
    left.columns === right.columns &&
    vector2Equals(left.separation, right.separation)
  );
}

// Both the last draw and the worker copy can survive a timing edit that leaves the frames in place.
export function sameLayout(a: PaddedAtlasLayout | AtlasSourceModel, b: AtlasSourceModel): boolean {
  if (!sameGrid(a, b) || a.tiles.size !== b.tiles.size) return false;
  // Overlapping tiles overwrite earlier texels, so a lookup by coordinate would miss a change.
  const entries = b.tiles.entries();
  for (const [key, tile] of a.tiles) {
    const [otherKey, other] = entries.next().value!;
    if (otherKey !== key || !vector2Equals(tile.sizeInAtlas, other.sizeInAtlas)) return false;
    if (!sameFrames(tile, other)) return false;
  }
  return true;
}
