import { vector2Equals, type Vector2 } from '../../godot/math/vector';
import type { ImageSize } from '../formats/image/imageSize';
import { emptyLike, type Pixels } from '../../utils/emptyLike';
import { atlasTileRegion, type AtlasSourceModel, type AtlasTileModel } from './types';

/** What the padded copy reads of a source: its grid, and each tile's size, without the tiles' data. */
export type PaddedAtlasLayout = Pick<AtlasSourceModel, 'margins' | 'separation' | 'textureRegionSize'> & {
  /** The size of the diffuse, which gives the grid. A map can have another size. */
  readonly textureSize: ImageSize;
  readonly tiles: ReadonlyMap<string, Pick<AtlasTileModel, 'sizeInAtlas'>>;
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
export function atlasGridSize(
  source: Pick<AtlasSourceModel, 'margins' | 'separation' | 'textureRegionSize'>,
  textureSize: ImageSize
): Vector2 {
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
export function paddedAtlasSize(
  source: Pick<AtlasSourceModel, 'margins' | 'separation' | 'textureRegionSize'>,
  textureSize: ImageSize
): ImageSize {
  const grid = atlasGridSize(source, textureSize);
  const cell = paddedCellSize(source);
  return { width: grid.x * cell.x, height: grid.y * cell.y };
}

/** A tile's cell in the padded atlas: its region with the padding on each side. */
function paddedCellSize({ textureRegionSize: region }: Pick<AtlasSourceModel, 'textureRegionSize'>): Vector2 {
  return { x: region.x + 2 * PADDING, y: region.y + 2 * PADDING };
}

/** `tile_set.cpp:5622`, frame 0 only: the model holds no animation frames. */
export function paddedAtlasPixels(pixels: AtlasPixels, source: PaddedAtlasLayout): AtlasPixels {
  const cell = paddedCellSize(source);
  const { width, height } = paddedAtlasSize(source, source.textureSize);
  const padded = { width, height, data: emptyLike(pixels.data, width * height * CHANNELS_PER_TEXEL) };
  for (const [key, tile] of source.tiles) {
    const [atlasX, atlasY] = key.split(':').map(Number) as [number, number];
    const region = atlasTileRegion(source, { x: atlasX, y: atlasY }, tile.sizeInAtlas);
    const base = { x: atlasX * cell.x + PADDING, y: atlasY * cell.y + PADDING };
    copyTileWithEdges(padded, pixels, region, base);
  }
  return padded;
}

/** The tile, then its four sides and four corners, in Godot's order (`tile_set.cpp:5640`). */
function copyTileWithEdges(target: AtlasPixels, source: AtlasPixels, region: Rect, base: Vector2): void {
  const { x, y, width, height } = region;
  const right = x + width - 1;
  const bottom = y + height - 1;
  const copy = (from: Rect, toX: number, toY: number) => blitRect(target, source, from, toX, toY);
  copy(region, base.x, base.y);
  copy({ x, y, width, height: 1 }, base.x, base.y - 1);
  copy({ x, y: bottom, width, height: 1 }, base.x, base.y + height);
  copy({ x, y, width: 1, height }, base.x - 1, base.y);
  copy({ x: right, y, width: 1, height }, base.x + width, base.y);
  copy({ x, y, width: 1, height: 1 }, base.x - 1, base.y - 1);
  copy({ x: right, y, width: 1, height: 1 }, base.x + width, base.y - 1);
  copy({ x, y: bottom, width: 1, height: 1 }, base.x - 1, base.y + height);
  copy({ x: right, y: bottom, width: 1, height: 1 }, base.x + width, base.y + height);
}

/** `image.cpp:3106`: the source rect and the destination clip to both images. */
function blitRect(target: AtlasPixels, source: AtlasPixels, from: Rect, toX: number, toY: number): void {
  let { x: fromX, y: fromY, width, height } = from;
  if (fromX < 0) [toX, width, fromX] = [toX - fromX, width + fromX, 0];
  if (fromY < 0) [toY, height, fromY] = [toY - fromY, height + fromY, 0];
  if (toX < 0) [fromX, width, toX] = [fromX - toX, width + toX, 0];
  if (toY < 0) [fromY, height, toY] = [fromY - toY, height + toY, 0];
  width = Math.max(0, Math.min(width, source.width - fromX, target.width - toX));
  height = Math.max(0, Math.min(height, source.height - fromY, target.height - toY));
  if (width === 0 || height === 0) return;
  for (let row = 0; row < height; row++) {
    const start = ((fromY + row) * source.width + fromX) * CHANNELS_PER_TEXEL;
    const end = start + width * CHANNELS_PER_TEXEL;
    target.data.set(
      source.data.subarray(start, end),
      ((toY + row) * target.width + toX) * CHANNELS_PER_TEXEL
    );
  }
}

/** The layout of `source` alone, which a worker job takes by structured clone. */
export function paddedAtlasLayout(source: AtlasSourceModel, textureSize: ImageSize): PaddedAtlasLayout {
  const { margins, separation, textureRegionSize } = source;
  const tiles = new Map([...source.tiles].map(([key, { sizeInAtlas }]) => [key, { sizeInAtlas }]));
  const { width, height } = textureSize;
  return { margins, separation, textureRegionSize, textureSize: { width, height }, tiles };
}

function sameGrid(a: Omit<PaddedAtlasLayout, 'textureSize'>, b: AtlasSourceModel): boolean {
  return (
    vector2Equals(a.margins, b.margins) &&
    vector2Equals(a.separation, b.separation) &&
    vector2Equals(a.textureRegionSize, b.textureRegionSize)
  );
}

/** Whether both place each tile in the same cell of the padded copy, for one size of the diffuse. */
export function sameLayout(a: Omit<PaddedAtlasLayout, 'textureSize'>, b: AtlasSourceModel): boolean {
  if (!sameGrid(a, b) || a.tiles.size !== b.tiles.size) return false;
  // Overlapping tiles overwrite earlier texels, so a lookup by coordinate would miss a change.
  const entries = b.tiles.entries();
  for (const [key, tile] of a.tiles) {
    const other = entries.next().value!;
    if (other[0] !== key || !vector2Equals(tile.sizeInAtlas, other[1].sizeInAtlas)) return false;
  }
  return true;
}
