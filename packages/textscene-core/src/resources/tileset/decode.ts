/**
 * The TileSet slice's decode (ADR-0031): a TileSet's grid and an atlas source's properties to the
 * `TileSetModel`, for the kinds of `kind.ts`. Lenient: silent on absent properties, warn-then-skip
 * on malformed ones, never throws.
 */

import { warn } from '@textscene/utils/logger';
import { indexedKeyRegex } from '../../godot/classdb/indexedKey.js';
import { slotInt } from '../../godot/variant/intSlots.js';
import { boolSlotValue } from '../../godot/variant/variantBool.js';
import { fileBoolArgument, fileInt32Argument } from '../../godot/variant/variantParser.js';
import { stringToInt } from '../../godot/string/string.js';
import { intOr, vec2iOr } from '../../parser/valueParsers';
import { propertyWrites } from '../../parser/overridePropertyWrites.js';
import { parseColorOrUndefined } from '../../utils/colorParser';
import { CANVAS_ITEM_MATERIAL } from '../materials/canvasitemmaterial/kind';
import { optionalReference, type Follow, type Read } from '../reading';
import { TEXTURE_2D } from '../textures/texture2d/kind';
import { texture2DSizeAtLoad } from '../textures/texture2d/sizeAtLoad';
import { defaultTileData } from './types';
import { TileLayout, TileOffsetAxis, TileShape } from '../../godot/scene/tileSet';
import type { AlternativeTileModel, AtlasSourceModel, AtlasTileModel, TileGrid, TileMaterial } from './types';
import type { Rgba } from '../../godot/math/math.js';
import { rect2Intersects, type Rect2 } from '../../godot/math/rect2.js';
import type { Vector2 } from '../../godot/math/vector.js';
import type { EnumValue } from '../../godot/classdb/enumNames.js';

/** The grid of a TileSet from its properties. */
export function decodeTileGrid(properties: Readonly<Record<string, string>>): TileGrid {
  const shape = intEnumOr(properties.tile_shape, TileShape.TILE_SHAPE_SQUARE, 'tile_shape');
  if (shape < TileShape.TILE_SHAPE_SQUARE || shape > TileShape.TILE_SHAPE_HEXAGON) {
    warn(`[TileSet] unknown tile_shape ${shape}: cells place on a square grid`);
  }

  // `set_tile_layout` and `set_tile_offset_axis` store any int (`tile_set.cpp:368-371`, `:376-379`).
  return {
    shape,
    layout: intEnumOr(properties.tile_layout, TileLayout.TILE_LAYOUT_STACKED, 'tile_layout') as EnumValue<
      typeof TileLayout
    >,
    offsetAxis: intEnumOr(
      properties.tile_offset_axis,
      TileOffsetAxis.TILE_OFFSET_AXIS_HORIZONTAL,
      'tile_offset_axis'
    ) as EnumValue<typeof TileOffsetAxis>,
    tileSize: tileSetVec2i(properties.tile_size, { x: 16, y: 16 }, 'tile_size'),
  };
}

function intEnumOr(value: string | undefined, fallback: number, label: string): number {
  if (value === undefined) return fallback;
  const n = slotInt(value);
  if (n === null) {
    warn(`[TileSet] invalid ${label} "${value}", using the default`);
    return fallback;
  }
  return n;
}

/** A tile's `material` reference to its material, or null for none. */
type TileMaterialResolver = (ref: string) => TileMaterial | null;

/** A material Godot loads that is no CanvasItemMaterial, or that it cannot load: plain canvas blending. */
const PLAIN_MATERIAL: TileMaterial = { properties: null };

/**
 * The material a tile's `material` names. One read for each reference, so tiles that name one
 * resource share one object, as Godot's loader hands both one `Ref` (`resource_format_text.cpp:113-114`,
 * `:142-144`), and the source records and warns once per material, not once per tile. A reference
 * that names nothing loads as null.
 */
function tileMaterialResolver(follow: Follow): TileMaterialResolver {
  const materialByRef = new Map<string, TileMaterial | null>();
  return (ref) => {
    if (!materialByRef.has(ref))
      materialByRef.set(ref, materialOf(follow.read(CANVAS_ITEM_MATERIAL, ref), ref));
    return materialByRef.get(ref)!;
  };
}

function materialOf(read: Read<TileMaterial>, ref: string): TileMaterial | null {
  if (read.status === 'loaded') return read.value;
  if (read.status === 'none' || read.status === 'pending') return null;
  if (read.reason === 'unknown-id') {
    warn(`[TileSet] material ${ref} names nothing, no material`);
    return null;
  }
  return PLAIN_MATERIAL;
}

/** A `TileSetAtlasSource` from its properties. Its texture and materials resolve in its own file. */
export function decodeAtlasSource(
  properties: Readonly<Record<string, string>>,
  follow: Follow
): AtlasSourceModel {
  const { layout, tiles } = readAtlasWrites(properties, follow);
  return {
    texture: optionalReference(follow, properties.texture),
    ...layout,
    // On unless the file says `false` (`tile_set.h:673`).
    usesTexturePadding: boolSlotValue(properties.use_texture_padding) !== false,
    tiles: resolveTiles(tiles, tileMaterialResolver(follow)),
  };
}

type AtlasLayout = Pick<AtlasSourceModel, 'margins' | 'separation' | 'textureRegionSize'>;
const LAYOUT_KEYS = new Map<string, keyof AtlasLayout>([
  ['margins', 'margins'],
  ['separation', 'separation'],
  ['texture_region_size', 'textureRegionSize'],
]);

/** A texture with a known size sets the room available for tiles (tile_set.cpp:4729-4745). */
function atlasGridAtLoad(
  textureRef: string | undefined,
  follow: Follow,
  { margins, separation, textureRegionSize: region }: AtlasLayout
): Vector2 | null {
  if (!textureRef) return null;
  const texture = follow.read(TEXTURE_2D, textureRef);
  if (texture.status === 'none') return { x: 0, y: 0 };
  const size = texture.value && texture2DSizeAtLoad(texture.value);
  if (!size) return null;
  const remaining = { x: size.x - margins.x - region.x, y: size.y - margins.y - region.y };
  if (remaining.x < 0 || remaining.y < 0) return { x: 0, y: 0 };
  return {
    x: 1 + Math.floor(remaining.x / (region.x + separation.x)),
    y: 1 + Math.floor(remaining.y / (region.y + separation.y)),
  };
}

/**
 * Per-tile keys: `x:y/size_in_atlas`, `x:y/<altId>` (0 = base) and
 * `x:y/<altId>/prop`. Others are ignored. `TileSetAtlasSource::_set` splits the
 * coordinate on `:` and gates each half on `is_valid_int()` (tile_set.cpp:4754),
 * which skips one leading sign (ustring.cpp:4752).
 */
const TILE_KEY_RE = indexedKeyRegex('^(#):(#)/(.+)$', 'is_valid_int');

/**
 * The alternative id below a tile coordinate, gated on `components[1]`'s
 * `is_valid_int()` (tile_set.cpp:4797). Matched after the fixed leaf names, so
 * `size_in_atlas` and `animation_frame_0/duration` never reach it.
 */
const ALT_KEY_RE = indexedKeyRegex('^(#)(?:/(.+))?$', 'is_valid_int');

/** One property as written: its full key, which a warning names, and its value. */
interface WrittenProperty {
  key: string;
  value: string;
}

/** A tile's keys, gathered before the decode. */
interface WrittenTile {
  rect: Rect2;
  cells: readonly string[] | null;
  /** Each alternative's `TileData` keys by leaf name. A bare `x:y/<altId>` key adds no leaf. */
  alternatives: Map<number, Map<string, WrittenProperty>>;
}

function resolveTiles(
  writtenTiles: ReadonlyMap<string, WrittenTile>,
  tileMaterial: TileMaterialResolver
): Map<string, AtlasTileModel> {
  const tiles = new Map<string, AtlasTileModel>();
  for (const [coords, written] of writtenTiles) {
    const alternatives = new Map<number, AlternativeTileModel>();
    for (const [altId, data] of written.alternatives) {
      alternatives.set(altId, decodeTileData(data, altId, tileMaterial));
    }
    tiles.set(coords, {
      sizeInAtlas: { x: written.rect.w, y: written.rect.h },
      alternatives,
    });
  }
  return tiles;
}

function readAtlasWrites(properties: Readonly<Record<string, string>>, follow: Follow) {
  const layout: AtlasLayout = {
    margins: { x: 0, y: 0 },
    separation: { x: 0, y: 0 },
    textureRegionSize: { x: 16, y: 16 },
  };
  let textureRef: string | undefined;
  let grid: Vector2 | null | undefined;
  const currentGrid = () => {
    if (grid === undefined) {
      grid =
        textureRef === undefined && Object.hasOwn(properties, 'texture')
          ? { x: 0, y: 0 }
          : atlasGridAtLoad(textureRef, follow, layout);
    }
    return grid;
  };
  const tiles = new Map<string, WrittenTile>();
  const cellOwners = new Map<string, WrittenTile>();
  const largeTiles = new Set<WrittenTile>();

  const roomFor = (rect: Rect2, cells: readonly string[] | null, current?: WrittenTile): boolean => {
    const bounds = currentGrid();
    if (bounds && (rect.x < 0 || rect.y < 0 || rect.x + rect.w > bounds.x || rect.y + rect.h > bounds.y))
      return false;
    if (
      cells?.some((key) => {
        const owner = cellOwners.get(key);
        return owner !== undefined && owner !== current;
      })
    )
      return false;
    for (const other of cells ? largeTiles : tiles.values()) {
      if (other !== current && rect2Intersects(rect, other.rect)) return false;
    }
    return true;
  };

  const occupy = (tile: WrittenTile) => {
    if (tile.cells) tile.cells.forEach((key) => cellOwners.set(key, tile));
    else largeTiles.add(tile);
  };

  const tileAt = (x: number, y: number): WrittenTile | undefined => {
    const coords = `${x}:${y}`;
    const existing = tiles.get(coords);
    if (existing) return existing;
    const rect = { x, y, w: 1, h: 1 };
    const cells = [coords];
    if (!roomFor(rect, cells)) return undefined;
    const tile = { rect, cells, alternatives: new Map([[0, new Map()]]) };
    tiles.set(coords, tile);
    occupy(tile);
    return tile;
  };

  for (const [key, value] of propertyWrites(properties)) {
    if (key === 'texture') {
      textureRef = value;
      grid = undefined;
      continue;
    }
    const slot = LAYOUT_KEYS.get(key);
    if (slot) {
      const size = tileSetVec2i(value, layout[slot], key);
      // The setters clamp each component independently (tile_set.cpp:4668-4707).
      const minimum = slot === 'textureRegionSize' ? 1 : 0;
      layout[slot] = { x: Math.max(minimum, size.x), y: Math.max(minimum, size.y) };
      grid = undefined;
      continue;
    }
    const m = TILE_KEY_RE.exec(key);
    if (!m) continue;
    const tile = tileAt(stringToInt(m[1]!), stringToInt(m[2]!));
    if (!tile) continue;
    const rest = m[3]!;
    if (rest === 'size_in_atlas') {
      const { w, h } = tile.rect;
      const size = tileSetVec2i(value, { x: w, y: h }, key);
      // The current size survives a refused move or an unchanged size sentinel (tile_set.cpp:5355-5365).
      if (size.x <= 0 || size.y <= 0 || (size.x === w && size.y === h)) continue;
      const resized = { ...tile.rect, w: size.x, h: size.y };
      const cells = indexedCells(resized);
      if (roomFor(resized, cells, tile)) {
        if (tile.cells) tile.cells.forEach((cell) => cellOwners.delete(cell));
        else largeTiles.delete(tile);
        tile.rect = resized;
        tile.cells = cells;
        occupy(tile);
      }
      continue;
    }

    const alt = ALT_KEY_RE.exec(rest);
    if (!alt) continue;
    // `int alternative_id = components[1].to_int()` (tile_set.cpp:4798).
    const altId = stringToInt(alt[1]!);
    // -1 is `INVALID_TILE_ALTERNATIVE`, which `_set` refuses (tile_set.cpp:4799).
    // Below that, `create_alternative_tile` re-seats at `next_alternative_id`.
    // Neither names an alternative a cell can address.
    if (altId < 0) continue;
    let data = tile.alternatives.get(altId);
    if (!data) tile.alternatives.set(altId, (data = new Map()));
    if (alt[2] !== undefined) data.set(alt[2], { key, value });
  }
  if (textureRef !== undefined) currentGrid();
  return { layout, tiles };
}

// Bound the cell index per tile when the texture size is unavailable.
const MAX_INDEXED_TILE_CELLS = 64;

function indexedCells({ x, y, w, h }: Rect2): string[] | null {
  if (w * h > MAX_INDEXED_TILE_CELLS) return null;
  const cells: string[] = [];
  for (let row = y; row < y + h; row++) {
    for (let col = x; col < x + w; col++) cells.push(`${col}:${row}`);
  }
  return cells;
}

/** One alternative's `TileData` from its written leaves, at `TileData`'s defaults where none is written. */
function decodeTileData(
  data: ReadonlyMap<string, WrittenProperty>,
  altId: number,
  tileMaterial: TileMaterialResolver
): AlternativeTileModel {
  const defaults = defaultTileData();
  const read = <T>(leaf: string, fallback: T, decode: (written: WrittenProperty) => T): T => {
    const written = data.get(leaf);
    return written ? decode(written) : fallback;
  };
  // Only an alternative tile allows a transform (tile_set.cpp:4807): the base tile's setters
  // refuse one (:6192, :6201, :6211).
  const transform = (leaf: string) => altId > 0 && read(leaf, false, ({ value }) => fileBoolArgument(value));
  return {
    flipH: transform('flip_h'),
    flipV: transform('flip_v'),
    transpose: transform('transpose'),
    textureOrigin: read('texture_origin', defaults.textureOrigin, ({ key, value }) =>
      tileSetVec2i(value, defaults.textureOrigin, key)
    ),
    modulate: read('modulate', defaults.modulate, ({ key, value }) => tileModulate(value, key)),
    material: read('material', defaults.material, ({ value }) => tileMaterial(value)),
    zIndex: read(
      'z_index',
      defaults.zIndex,
      ({ key, value }) => fileInt32Argument(value) ?? intOr(value, defaults.zIndex, `[TileSet] ${key}`)
    ),
    ySortOrigin: read(
      'y_sort_origin',
      defaults.ySortOrigin,
      ({ key, value }) => fileInt32Argument(value) ?? intOr(value, defaults.ySortOrigin, `[TileSet] ${key}`)
    ),
  };
}

function tileModulate(value: string, key: string): Rgba {
  const color = parseColorOrUndefined(value);
  if (color) return color;
  warn(`[TileSet] ${key}: invalid Color "${value}", using white`);
  return defaultTileData().modulate;
}

function tileSetVec2i(value: string | undefined, fallback: Vector2, key: string): Vector2 {
  return vec2iOr(value, fallback, `[TileSet] ${key}`);
}
