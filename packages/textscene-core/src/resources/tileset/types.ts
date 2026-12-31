/**
 * The TileSet data model shared by the tile node slices, this slice's decode and the placement
 * and geometry math, free of React and THREE. It carries `tileDrawInfo` beside the shapes, since a
 * consumer holding the types needs it to read the data.
 */

import type { CanvasItemMaterialSlot } from '../materials/canvasitemmaterial/kind';
import type { SceneFile } from '../formats/packedscene/kind';
import type { ScopedReference } from '../reading';
import type { DrawableCell } from './drawableCell';
import type { Rgba } from '../../godot/math/math';
import type { Vector2 } from '../../godot/math/vector';
import type { OccluderPolygon2DData } from '../shapes/occluderpolygon2d/types';
import {
  TILE_TRANSFORM_FLIP_H,
  TILE_TRANSFORM_FLIP_V,
  TILE_TRANSFORM_TRANSPOSE,
  type TileLayout,
  type TileOffsetAxis,
} from '../../godot/scene/tileSet';
import type { EnumValue } from '../../godot/classdb/enumNames.js';

/** The grid surface of a TileSet that placement math needs. */
export interface TileGrid {
  /** A `TileShape`, or any integer a scene stores: placement treats an unknown one as square. */
  shape: number;
  layout: EnumValue<typeof TileLayout>;
  offsetAxis: EnumValue<typeof TileOffsetAxis>;
  tileSize: Vector2;
}

/** A resolved TileSet: grid shape plus its sources, ready for pure lookups. */
export interface TileSetModel extends TileGrid {
  /** `uv_clipping`: each tile's draw clips its UV to its region (`tile_map_layer.cpp:2700`). */
  usesUvClipping: boolean;
  /** Atlas sources keyed by their `sources/N` id. */
  sources: Map<number, AtlasSourceModel>;
  /** Scene-collection sources keyed by their `sources/N` id, in the id space of `sources`. */
  sceneSources: Map<number, SceneCollectionSourceModel>;
  /** `occlusion_layer_N`, by index. A tile's occluders past the last cast nothing (`tile_set.cpp:5955`). */
  occlusionLayers: readonly TileOcclusionLayer[];
  /** A tile's collision polygons on a layer past this count make no body. */
  // tile_set.cpp:5957
  physicsLayerCount: number;
}

/** A TileSet occlusion layer (`tile_set.h:321-324`). */
export interface TileOcclusionLayer {
  lightMask: number;
  sdfCollision: boolean;
}

export interface SceneTileModel {
  /** Null for a scene tile with no scene: it draws no instance. */
  scene: SceneFile | null;
  /** The editor draws a placeholder circle for the tile. It changes nothing a game draws. */
  displayPlaceholder: boolean;
}

/** A `TileSetScenesCollectionSource`: scene tiles keyed by scene id. Its only tile is at (0, 0). */
export interface SceneCollectionSourceModel {
  scenes: Map<number, SceneTileModel>;
}

export interface AtlasSourceModel {
  /** Null for a source with no texture, which draws nothing. It resolves in the file that holds the source. */
  texture: ScopedReference | null;
  margins: Vector2;
  separation: Vector2;
  textureRegionSize: Vector2;
  /** `use_texture_padding`: the draw samples a copy of the atlas with each tile's edge repeated around it. */
  usesTexturePadding: boolean;
  /** Per-tile entries keyed `${atlasX}:${atlasY}`. */
  tiles: Map<string, AtlasTileModel>;
}

export interface AtlasTileModel {
  sizeInAtlas: Vector2;
  animation: TileAnimation | null;
  /** Only animations of unknown fit need a bounds check. A refused tile can still hold alternatives. */
  frameReservation?: 'unchecked' | 'refused';
  /** Alternative tiles keyed by alternative id; 0 = the base tile. */
  alternatives: Map<number, AlternativeTileModel>;
}

export interface TileAnimation {
  columns: number;
  separation: Vector2;
  speed: number;
  /** The low 32 bits of the file's int, unsigned, so a value outside `TileAnimationMode` stays. */
  mode: number;
  /** Long animations store durations sparsely. An unwritten frame lasts one second. */
  durations: readonly number[];
}

interface TileOrientation {
  flipH: boolean;
  flipV: boolean;
  transpose: boolean;
}

/**
 * A tile's own material (`TileData.material`). Tiles that name one resource share one object, so
 * identity compares as Godot's `Ref` does.
 */
export type TileMaterial = CanvasItemMaterialSlot;

/** One alternative tile's `TileData`, the per-tile properties that change a frame. */
export interface AlternativeTileModel extends TileOrientation {
  textureOrigin: Vector2;
  /** sRGB, multiplied onto the tile's pixels (`tile_map_layer.cpp:2690`). */
  modulate: Rgba;
  /** Null for no material: the tile then uses its layer's (`tile_map_layer.cpp:350`). */
  material: TileMaterial | null;
  /** Relative to the layer's `z_final` (`tile_map_layer.cpp:356-357`). */
  zIndex: number;
  /** Added to the row key of a y-sorted layer (`tile_map_layer.cpp:547`). */
  ySortOrigin: number;
  /** Each occlusion layer's polygons, by index. A null polygon casts nothing (`tile_map_layer.cpp:669`). */
  occluders: readonly (readonly (OccluderPolygon2DData | null)[])[];
  /** By physics layer, then by polygon. */
  collisionPolygons: readonly TileCollisionPolygon[];
}

/** A collision polygon of a tile, with what its physics layer sets on the tile. */
export interface TileCollisionPolygon {
  physicsLayer: number;
  linearVelocity: Vector2;
  /** Radians each second. */
  angularVelocity: number;
  /** Relative to the cell's centre, in Godot pixels, or empty for a polygon with no shape. */
  points: readonly Vector2[];
  isOneWay: boolean;
  oneWayMargin: number;
}

const TILE_TRANSFORM_MASK = TILE_TRANSFORM_FLIP_H | TILE_TRANSFORM_FLIP_V | TILE_TRANSFORM_TRANSPOSE;

/** The authored alternative a cell's id names, its transform bits cleared (`tile_set.cpp:5320-5322`). */
export function alternativeNoTransform(alternativeId: number): number {
  return alternativeId & ~TILE_TRANSFORM_MASK;
}

// tile_set.cpp:5283-5296,5333-5345
/** @canonical Atlas coordinates of one tile animation frame */
export function atlasFrameCoords(
  start: Vector2,
  tile: { sizeInAtlas: Vector2; animation?: Pick<TileAnimation, 'columns' | 'separation'> | null },
  frame: number
): Vector2 {
  const { sizeInAtlas, animation } = tile;
  if (!animation || frame === 0) return start;
  const { columns, separation } = animation;
  return {
    x: start.x + (sizeInAtlas.x + separation.x) * (columns ? frame % columns : frame),
    y: start.y + (sizeInAtlas.y + separation.y) * (columns ? Math.floor(frame / columns) : 0),
  };
}

/** tile_set.cpp:5283-5296 */
export function atlasTileRegion(
  source: Pick<AtlasSourceModel, 'margins' | 'separation' | 'textureRegionSize'>,
  atlasCoords: Vector2,
  sizeInAtlas: Vector2
): TileDrawInfo['regionPx'] {
  const { margins, separation, textureRegionSize: region } = source;
  return {
    x: margins.x + atlasCoords.x * (region.x + separation.x),
    y: margins.y + atlasCoords.y * (region.y + separation.y),
    width: region.x * sizeInAtlas.x + separation.x * (sizeInAtlas.x - 1),
    height: region.y * sizeInAtlas.y + separation.y * (sizeInAtlas.y - 1),
  };
}

export interface TileDrawInfo {
  /** Pixel rect of the tile's texture region within the atlas (image-Y top-left). */
  regionPx: { x: number; y: number; width: number; height: number };
  orientation: TileOrientation;
  /** Where the tile's centre sits from its cell's centre, in Godot pixels. */
  centreOffset: Vector2;
}

/**
 * A drawable cell's draw info. The cell's transform bits compose with its tile's own, transposed
 * first, and move the texture origin with them, as `compute_transformed_tile_dest_rect` does
 * (`tile_map_layer.cpp:2727-2774`).
 */
export function tileDrawInfo(
  source: AtlasSourceModel,
  cell: Pick<DrawableCell, 'atlasCoords' | 'alternativeId' | 'tile' | 'tileData'>
): TileDrawInfo {
  const { atlasCoords, alternativeId, tile, tileData } = cell;
  const cellTranspose = (alternativeId & TILE_TRANSFORM_TRANSPOSE) !== 0;
  const cellFlipH = (alternativeId & TILE_TRANSFORM_FLIP_H) !== 0;
  const cellFlipV = (alternativeId & TILE_TRANSFORM_FLIP_V) !== 0;
  const { textureOrigin } = tileData;
  const origin = cellTranspose ? { x: textureOrigin.y, y: textureOrigin.x } : textureOrigin;

  return {
    regionPx: atlasTileRegion(source, atlasCoords, tile.sizeInAtlas),
    orientation: {
      // A cell transpose swaps the axes the tile's own flips act on.
      flipH: cellFlipH !== (cellTranspose ? tileData.flipV : tileData.flipH),
      flipV: cellFlipV !== (cellTranspose ? tileData.flipH : tileData.flipV),
      transpose: tileData.transpose !== cellTranspose,
    },
    centreOffset: {
      x: cellFlipH ? origin.x : -origin.x,
      y: cellFlipV ? origin.y : -origin.y,
    },
  };
}

/** `TileData`'s own defaults (tile_set.h:851-858), as a fresh object a decode may fill. */
export function defaultTileData(): AlternativeTileModel {
  return {
    flipH: false,
    flipV: false,
    transpose: false,
    textureOrigin: { x: 0, y: 0 },
    modulate: { r: 1, g: 1, b: 1, a: 1 },
    material: null,
    zIndex: 0,
    ySortOrigin: 0,
    occluders: [],
    collisionPolygons: [],
  };
}
