/**
 * The TileSet slice's decode (ADR-0031): a TileSet's grid and an atlas source's properties to the
 * `TileSetModel`, for the kinds of `kind.ts`. Lenient: silent on absent properties, warn-then-skip
 * on malformed ones, never throws.
 */

import { warn } from '@textscene/utils/logger';
import { indexedKeyRegex } from '../../godot/classdb/indexedKey.js';
import { toInt32 } from '../../godot/variant/intWidth.js';
import { slotInt } from '../../godot/variant/intSlots.js';
import type { VariantReading } from '../../godot/variant/strToVar.js';
import { NO_AREA } from '../texture2DSize';
import { boolSlotValue } from '../../godot/variant/variantBool.js';
import type { ImageSize } from '../formats/image/imagePixels';
import {
  fileBoolArgument,
  fileEnumArgument,
  fileFloatArgument,
  fileInt32Argument,
  fileVector2iArgument,
  firstVariantInt32Argument,
} from '../../godot/variant/variantParser.js';
import { stringToInt } from '../../godot/string/string.js';
import { intOr, vec2iOr } from '../../parser/valueParsers';
import { propertyWrites } from '../../parser/overridePropertyWrites.js';
import { parseColorOrUndefined } from '../../utils/colorParser';
import { CANVAS_ITEM_MATERIAL, NO_MATERIAL } from '../materials/canvasitemmaterial/kind';
import { OCCLUDER_POLYGON_2D, type OccluderPolygon2DData } from '../shapes/occluderpolygon2d';
import { optionalReference, type Follow, type Read } from '../reading';
import { sizeFits, type SizeAtLoad } from '../textures/texture2d/textureSizeChoices';
import { texture2DSizeAtLoad } from '../textures/texture2d/sizeAtLoad';
import { decodeTileCollisionPolygons } from './tileCollisionPolygons';
import { intVariant } from './typedVariant';
import { defaultTileData } from './types';
import { TileAnimationMode, TileLayout, TileOffsetAxis, TileShape } from '../../godot/scene/tileSet';
import type {
  AlternativeTileModel,
  AtlasSourceModel,
  AtlasTileModel,
  TileAnimation,
  TileGrid,
  TileMaterial,
} from './types';
import type { Rgba } from '../../godot/math/math.js';
import type { Rect2 } from '../../godot/math/rect2.js';
import { frameBounds, framesIntersect, type AtlasFrames } from './atlasFrames.js';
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

/** A tile's occluder reference to its polygon, or null for none. */
type TileOccluderResolver = (ref: string) => OccluderPolygon2DData | null;

/** The polygon an occluder reference names. One read for each reference, as for a material. */
function tileOccluderResolver(follow: Follow): TileOccluderResolver {
  const polygonByRef = new Map<string, OccluderPolygon2DData | null>();
  return (ref) => {
    if (!polygonByRef.has(ref)) {
      const read = follow.read(OCCLUDER_POLYGON_2D, ref);
      polygonByRef.set(ref, read.status === 'loaded' ? read.value : null);
    }
    return polygonByRef.get(ref)!;
  };
}

function materialOf(read: Read<TileMaterial>, ref: string): TileMaterial | null {
  if (read.status === 'loaded') return read.value;
  if (read.status === 'none' || read.status === 'pending') return null;
  if (read.reason === 'unknown-id') {
    warn(`[TileSet] material ${ref} names nothing, no material`);
    return null;
  }
  return NO_MATERIAL;
}

/** A `TileSetAtlasSource` from its properties. Its texture and materials resolve in its own file. */
export function decodeAtlasSource(
  properties: Readonly<Record<string, string>>,
  follow: Follow
): AtlasSourceModel {
  const { layout, tiles, hasTextureArea, textureSizes, needsReplay } = readAtlasWrites(properties, (ref) =>
    texture2DSizeAtLoad(ref, follow)
  );
  const source = {
    texture: optionalReference(follow, properties.texture),
    ...layout,
    // On unless the file says `false` (`tile_set.h:673`).
    usesTexturePadding: boolSlotValue(properties.use_texture_padding) !== false,
    tiles: resolveTiles(tiles, follow, hasTextureArea),
  };
  if (needsReplay) pendingFrames.set(source, { properties, textureSizes });
  return source;
}

interface PendingFrames {
  properties: Readonly<Record<string, string>>;
  textureSizes: ReadonlyMap<string, SizeAtLoad>;
  resolved?: { width: number; height: number; source: AtlasSourceModel };
}

// eslint-disable-next-line no-restricted-syntax -- Only decodeAtlasSource has the writes to register here.
const pendingFrames = new WeakMap<AtlasSourceModel, PendingFrames>();

// A rejected growth keeps the previous count, which may differ from the number of frames that fit.
/** @canonical Resolve uncertain tile reservations at the loaded texture size */
export function atlasAtSize(source: AtlasSourceModel, { width, height }: ImageSize): AtlasSourceModel {
  const pending = pendingFrames.get(source);
  if (!pending) return source;
  const { properties, textureSizes, resolved } = pending;
  if (resolved?.width === width && resolved.height === height) return resolved.source;
  const { tiles } = readAtlasWrites(properties, (ref) =>
    ref === properties.texture ? { x: width, y: height } : (textureSizes.get(ref) ?? null)
  );
  const result = { ...source, tiles: new Map<string, AtlasTileModel>() };
  for (const [coords, written] of tiles) {
    const tile = source.tiles.get(coords);
    if (tile) result.tiles.set(coords, atlasTile(written, tile.alternatives));
  }
  pending.resolved = { width, height, source: result };
  return result;
}

type AtlasLayout = Pick<AtlasSourceModel, 'margins' | 'separation' | 'textureRegionSize'>;
const LAYOUT_KEYS = new Map<string, keyof AtlasLayout>([
  ['margins', 'margins'],
  ['separation', 'separation'],
  ['texture_region_size', 'textureRegionSize'],
]);

// tile_set.cpp:4752-4756 requires two signed integer coordinates.
const TILE_KEY_RE = indexedKeyRegex('^(#):(#)/(.+)$', 'is_valid_int');
const ALT_KEY_RE = indexedKeyRegex('^(#)(?:/(.+))?$', 'is_valid_int');
// tile_set.cpp:4749,4787-4794
const FRAME_DURATION_RE = indexedKeyRegex('^animation_frame_(#)/duration$', 'is_valid_int');

/** One property as written: its full key, which a warning names, and its value. */
interface WrittenProperty {
  key: string;
  value: string;
}

/** A tile's keys, gathered before the decode. */
interface WrittenTile {
  frames: AtlasFrames;
  needsBoundsCheck?: boolean;
  speed: number;
  mode: number;
  durations?: number[];
  /** Each alternative's `TileData` keys by leaf name. A bare `x:y/<altId>` key adds no leaf. */
  alternatives: Map<number, Map<string, WrittenProperty>>;
}

function resolveTiles(
  writtenTiles: ReadonlyMap<string, WrittenTile>,
  follow: Follow,
  hasTextureArea: boolean
): Map<string, AtlasTileModel> {
  const tiles = new Map<string, AtlasTileModel>();
  const resolve = { material: tileMaterialResolver(follow), occluder: tileOccluderResolver(follow) };
  for (const [coords, written] of writtenTiles) {
    if (!hasTextureArea && written.frames.count === 0) continue;
    const alternatives = new Map<number, AlternativeTileModel>();
    for (const [altId, data] of written.alternatives) {
      alternatives.set(altId, decodeTileData(data, altId, resolve, follow.variantReading));
    }
    tiles.set(coords, atlasTile(written, alternatives));
  }
  return tiles;
}

function atlasTile(written: WrittenTile, alternatives: Map<number, AlternativeTileModel>): AtlasTileModel {
  const tile: AtlasTileModel = {
    sizeInAtlas: { x: written.frames.rect.w, y: written.frames.rect.h },
    animation: tileAnimation(written),
    alternatives,
  };
  if (!written.frames.count) tile.frameReservation = 'refused';
  else if (tile.animation && written.needsBoundsCheck) tile.frameReservation = 'unchecked';
  return tile;
}

// Unknown texture bounds can admit billions of frames. Keep long runs of defaults sparse.
const DENSE_DURATION_LIMIT = 4096;

function tileAnimation(tile: WrittenTile): TileAnimation | null {
  const { count, columns, separation } = tile.frames;
  if (count <= 1) return null;
  const durations = tile.durations ?? [];
  // tile_set.cpp:5131-5134
  if (count <= DENSE_DURATION_LIMIT) {
    for (let frame = 0; frame < count; frame++) durations[frame] ??= 1;
  } else {
    durations[count - 1] ??= 1;
  }
  return { columns, separation, speed: tile.speed, mode: tile.mode, durations };
}

function readAtlasWrites(properties: Readonly<Record<string, string>>, sizeOf: (ref: string) => SizeAtLoad) {
  const layout: AtlasLayout = {
    margins: { x: 0, y: 0 },
    separation: { x: 0, y: 0 },
    textureRegionSize: { x: 16, y: 16 },
  };
  let textureRef: string | undefined;
  let needsReplay = false;
  const textureSizes = new Map<string, SizeAtLoad>();
  const currentTextureSize = (): SizeAtLoad => {
    if (textureRef === undefined) return Object.hasOwn(properties, 'texture') ? NO_AREA : null;
    const cached = textureSizes.get(textureRef);
    if (cached !== undefined) return cached;
    const size = sizeOf(textureRef);
    textureSizes.set(textureRef, size);
    return size;
  };
  const tiles = new Map<string, WrittenTile>();
  const occupancy = new AtlasOccupancy();

  const roomFor = (frames: AtlasFrames, current?: AtlasFrames): boolean | null => {
    const rect = frameBounds(frames);
    if (rect.x < 0 || rect.y < 0) return false;
    // tile_set.cpp:4729-4745 leaves a separation only between adjacent regions.
    const columns = rect.x + rect.w;
    const rows = rect.y + rect.h;
    const fits = sizeFits(
      currentTextureSize(),
      layout.margins.x + columns * layout.textureRegionSize.x + (columns - 1) * layout.separation.x,
      layout.margins.y + rows * layout.textureRegionSize.y + (rows - 1) * layout.separation.y
    );
    const resolveAtLoad = fits === null && textureRef !== undefined && textureRef === properties.texture;
    needsReplay ||= resolveAtLoad;
    // Keep a new tile available for replay if only an uncertain reservation covers its origin.
    const confirmedOnly = fits === true || (resolveAtLoad && !current);
    return fits === false || occupancy.intersects(frames, confirmedOnly, current) ? false : fits;
  };

  const tileAt = (x: number, y: number, hasAlternative: boolean): WrittenTile | undefined => {
    const coords = `${x}:${y}`;
    const existing = tiles.get(coords);
    if (existing) return existing;
    const rect = { x, y, w: 1, h: 1 };
    const frames = { rect, count: 1, columns: 0, separation: NO_AREA };
    const room = roomFor(frames);
    const occupiesSpace = room !== false;
    // An alternative can create TileData at a refused coordinate (tile_set.cpp:4800-4808).
    if (!occupiesSpace && !hasAlternative) return undefined;
    const alternatives = new Map<number, Map<string, WrittenProperty>>();
    if (occupiesSpace) alternatives.set(0, new Map());
    if (!occupiesSpace) frames.count = 0;
    // tile_set.h:642-646
    const tile = { frames, alternatives, speed: 1, mode: TileAnimationMode.TILE_ANIMATION_MODE_DEFAULT };
    tiles.set(coords, tile);
    if (occupiesSpace) occupancy.add(frames, room === true);
    return tile;
  };

  for (const [key, value] of propertyWrites(properties)) {
    if (key === 'texture') {
      textureRef = value;
      continue;
    }
    const slot = LAYOUT_KEYS.get(key);
    if (slot) {
      const size = atlasSize(value, layout[slot], key);
      // The setters clamp each component independently (tile_set.cpp:4668-4707).
      const minimum = slot === 'textureRegionSize' ? 1 : 0;
      layout[slot] = { x: Math.max(minimum, size.x), y: Math.max(minimum, size.y) };
      continue;
    }
    const m = TILE_KEY_RE.exec(key);
    if (!m) continue;
    const rest = m[3]!;
    const alt = ALT_KEY_RE.exec(rest);
    const altId = alt ? stringToInt(alt[1]!) : undefined;
    const x = stringToInt(m[1]!);
    const y = stringToInt(m[2]!);
    if (x === -1 && y === -1) continue;
    const tile = tileAt(x, y, altId !== undefined && altId >= 0);
    if (!tile) continue;
    if (!alt) {
      // tile_set.cpp:4766-4794
      const name = rest.split('/', 1)[0]!;
      const duration = FRAME_DURATION_RE.exec(rest);
      const frame = duration ? stringToInt(duration[1]!) : -1;
      const next = writtenFrames(tile.frames, name, value, frame);
      if (next) {
        const room = roomFor(next, tile.frames);
        if (room === false) continue;
        if (tile.frames.count) occupancy.remove(tile.frames);
        occupancy.add(next, room === true, tile.frames);
        tile.frames = next;
        tile.needsBoundsCheck = room === null;
        if (tile.durations && tile.durations.length > next.count) tile.durations.length = next.count;
      }
      writeTiming(tile, name, value, frame);
      continue;
    }

    // -1 is `INVALID_TILE_ALTERNATIVE`, which `_set` refuses (tile_set.cpp:4799).
    // Below that, `create_alternative_tile` re-seats at `next_alternative_id`.
    // Neither names an alternative a cell can address.
    if (altId === undefined || altId < 0) continue;
    let data = tile.alternatives.get(altId);
    if (!data) tile.alternatives.set(altId, (data = new Map()));
    if (alt[2] !== undefined) data.set(alt[2], { key, value });
  }
  const hasTextureArea = sizeFits(currentTextureSize(), 1, 1) !== false;
  return { layout, tiles, hasTextureArea, textureSizes, needsReplay };
}

function atlasSize(value: string, fallback: Vector2, key: string): Vector2 {
  return fileVector2iArgument(value) ?? tileSetVec2i(value, fallback, key);
}

function writeTiming(tile: WrittenTile, key: string, value: string, frame: number): void {
  // tile_set.cpp:4781-4782,5102-5105, variant.h:498-499
  if (key === 'animation_mode') {
    tile.mode = fileEnumArgument(value) ?? tile.mode;
    return;
  }
  if (key !== 'animation_speed' && (frame < 0 || frame >= tile.frames.count)) return;
  const seconds = fileFloatArgument(value, 'firstVariantFloat32');
  // tile_set.cpp:5090,5152
  if (seconds === undefined || seconds <= 0) return;
  if (key === 'animation_speed') tile.speed = seconds;
  else (tile.durations ??= [])[frame] = seconds;
}

function writtenFrames(
  frames: AtlasFrames,
  key: string,
  value: string,
  frame: number
): AtlasFrames | undefined {
  switch (key) {
    case 'size_in_atlas': {
      const { w, h } = frames.rect;
      const size = atlasSize(value, { x: w, y: h }, key);
      if (frames.count && size.x > 0 && size.y > 0 && (size.x !== w || size.y !== h))
        return { ...frames, rect: { ...frames.rect, w: size.x, h: size.y } };
      break;
    }
    case 'animation_columns': {
      // tile_set.cpp:5044
      const columns = firstVariantInt32Argument(value);
      if (frames.count && columns !== undefined && columns >= 0 && columns !== frames.columns)
        return { ...frames, columns };
      break;
    }
    case 'animation_separation': {
      // tile_set.cpp:5067
      const separation = atlasSize(value, frames.separation, key);
      if (frames.count && separation.x >= 0 && separation.y >= 0) return { ...frames, separation };
      break;
    }
    case 'animation_frames_count': {
      // tile_set.cpp:5118
      const count = firstVariantInt32Argument(value);
      if (count !== undefined && count > 0 && count !== frames.count) return { ...frames, count };
      break;
    }
    default: {
      const count = toInt32(frame + 1);
      if (count > frames.count) return { ...frames, count };
    }
  }
}

type TileBuckets = Map<string, Set<AtlasFrames>>;

class AtlasOccupancy {
  private readonly levels = new Map<number, TileBuckets>();

  // An unknown texture size cannot prove that a new reservation fits.
  private readonly uncertain = new WeakMap<AtlasFrames, AtlasFrames | null>();

  intersects(frames: AtlasFrames, confirmedOnly: boolean, except?: AtlasFrames): boolean {
    const rect = frameBounds(frames);
    for (const [pitch, buckets] of this.levels) {
      const bounds = bucketBounds(rect, pitch);
      // A large query can cross more grid cells than the index holds.
      const candidates = bounds.w * bounds.h > buckets.size ? buckets.values() : bucketsIn(bounds, buckets);
      for (const group of candidates) {
        for (const tile of group) {
          if (tile === except) continue;
          const occupied = confirmedOnly ? this.confirmedFrames(tile) : tile;
          if (occupied && framesIntersect(frames, occupied)) return true;
        }
      }
    }
    return false;
  }

  private confirmedFrames(tile: AtlasFrames): AtlasFrames | null {
    const known = this.uncertain.get(tile);
    return known === undefined ? tile : known;
  }

  add(tile: AtlasFrames, knownBounds: boolean, previous?: AtlasFrames): void {
    if (!knownBounds) {
      const confirmed = previous && previous.count > 0 ? this.confirmedFrames(previous) : null;
      this.uncertain.set(tile, confirmed && sharedFrames(confirmed, tile));
    }
    const rect = frameBounds(tile);
    const pitch = bucketPitch(rect);
    let buckets = this.levels.get(pitch);
    if (!buckets) this.levels.set(pitch, (buckets = new Map()));
    for (const key of bucketKeys(bucketBounds(rect, pitch))) {
      let group = buckets.get(key);
      if (!group) buckets.set(key, (group = new Set()));
      group.add(tile);
    }
  }

  remove(tile: AtlasFrames): void {
    const rect = frameBounds(tile);
    const pitch = bucketPitch(rect);
    const buckets = this.levels.get(pitch)!;
    for (const key of bucketKeys(bucketBounds(rect, pitch))) {
      const group = buckets.get(key)!;
      group.delete(tile);
      if (group.size === 0) buckets.delete(key);
    }
    if (buckets.size === 0) this.levels.delete(pitch);
  }
}

// A resize under unknown bounds may be refused. Only cells covered by both outcomes are certain.
function sharedFrames(before: AtlasFrames, after: AtlasFrames): AtlasFrames {
  if (
    before.rect.w === after.rect.w &&
    before.rect.h === after.rect.h &&
    before.columns === after.columns &&
    before.separation.x === after.separation.x &&
    before.separation.y === after.separation.y
  )
    return { ...after, count: Math.min(before.count, after.count) };
  const w = Math.min(before.rect.w, after.rect.w);
  const h = Math.min(before.rect.h, after.rect.h);
  return { ...after, rect: { ...after.rect, w, h }, count: 1 };
}

function bucketPitch({ w, h }: Rect2): number {
  // Each tile fits into at most four buckets at its own scale.
  return 2 ** Math.ceil(Math.log2(Math.max(w, h)));
}

function bucketBounds({ x, y, w, h }: Rect2, pitch: number): Rect2 {
  const left = Math.floor(x / pitch);
  const top = Math.floor(y / pitch);
  return {
    x: left,
    y: top,
    w: Math.floor((x + w - 1) / pitch) - left + 1,
    h: Math.floor((y + h - 1) / pitch) - top + 1,
  };
}

function* bucketKeys({ x, y, w, h }: Rect2): Iterable<string> {
  for (let row = y; row < y + h; row++) {
    for (let col = x; col < x + w; col++) yield `${col}:${row}`;
  }
}

function* bucketsIn(bounds: Rect2, buckets: TileBuckets): Iterable<Set<AtlasFrames>> {
  for (const key of bucketKeys(bounds)) {
    const group = buckets.get(key);
    if (group) yield group;
  }
}

/** One alternative's `TileData` from its written leaves, at `TileData`'s defaults where none is written. */
function decodeTileData(
  data: ReadonlyMap<string, WrittenProperty>,
  altId: number,
  resolve: { material: TileMaterialResolver; occluder: TileOccluderResolver },
  reading: VariantReading
): AlternativeTileModel {
  const defaults = defaultTileData();
  const read = <T>(leaf: string, fallback: T, decode: (written: WrittenProperty) => T): T => {
    const written = data.get(leaf);
    return written ? decode(written) : fallback;
  };
  // Only an alternative tile allows a transform (tile_set.cpp:4807): the base tile's setters
  // refuse one (:6192, :6201, :6211).
  const transform = (leaf: string) =>
    altId > 0 && read(leaf, false, ({ value }) => fileBoolArgument(value, reading));
  return {
    flipH: transform('flip_h'),
    flipV: transform('flip_v'),
    transpose: transform('transpose'),
    textureOrigin: read('texture_origin', defaults.textureOrigin, ({ key, value }) =>
      tileSetVec2i(value, defaults.textureOrigin, key)
    ),
    modulate: read('modulate', defaults.modulate, ({ key, value }) => tileModulate(value, key)),
    material: read('material', defaults.material, ({ value }) => resolve.material(value)),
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
    occluders: tileOccluders(data, resolve.occluder),
    collisionPolygons: decodeTileCollisionPolygons(data, reading),
  };
}

/** `occlusion_layer_N/polygon_K/polygon`, the legacy `occlusion_layer_N/polygon`, or `polygons_count`. */
const OCCLUDER_LEAF_RE = indexedKeyRegex(
  '^occlusion_layer_(#)/(?:(polygon|polygons_count)|polygon_(#)/polygon)$',
  'is_valid_int'
);

/** Each occlusion layer's polygons, in the order `TileData::_set` takes them (`tile_set.cpp:6709-6760`). */
function tileOccluders(
  data: ReadonlyMap<string, WrittenProperty>,
  occluderOf: TileOccluderResolver
): (OccluderPolygon2DData | null)[][] {
  const layers: (OccluderPolygon2DData | null)[][] = [];
  for (const [leaf, { value }] of data) {
    const match = OCCLUDER_LEAF_RE.exec(leaf);
    if (!match) continue;
    const layer = stringToInt(match[1]!);
    if (layer < 0) continue;
    if (match[2] === 'polygons_count') {
      const count = intVariant(value);
      // `set_occluder_polygons_count` refuses a layer no polygon made, and a negative count (`:6280-6281`).
      if (count !== undefined && count >= 0 && layer < layers.length) layers[layer]!.length = count;
      continue;
    }
    const index = match[2] === 'polygon' ? 0 : stringToInt(match[3]!);
    if (index < 0) continue;
    while (layers.length <= layer) layers.push([]);
    const polygons = layers[layer]!;
    while (polygons.length <= index) polygons.push(null);
    polygons[index] = occluderOf(value);
  }
  return layers;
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
