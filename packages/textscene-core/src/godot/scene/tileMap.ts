/** Godot 4.6.3's TileMap and TileMapLayer facts a scene's properties carry. */

import { enumNamesByValue } from '../classdb/enumNames.js';

/**
 * `TileMap::VisibilityMode` (`scene/2d/tile_map.h:56-60`) and `TileMapLayer::DebugVisibilityMode`
 * (`tile_map_layer.h:341-345`): two C++ enums with the same members and the same hint string, so
 * one table serves `collision_visibility_mode` and `navigation_visibility_mode` of both nodes.
 */
export const TileMapVisibilityMode = {
  DEFAULT: 0,
  FORCE_SHOW: 1,
  FORCE_HIDE: 2,
} as const;

/** Each visibility mode by its integer, spelled as its constant. */
export const TILE_MAP_VISIBILITY_MODE_NAMES = enumNamesByValue(TileMapVisibilityMode);

/** The leaves `register_property` declares (`tile_map.cpp:1030-1039`). */
export const TILE_MAP_LAYER_LEAF_NAMES = [
  'name',
  'enabled',
  'modulate',
  'y_sort_enabled',
  'y_sort_origin',
  'z_index',
  'navigation_enabled',
  'tile_data',
] as const;

/** `TileMapDataFormat` (`tile_map.h:62-66`), `TILE_MAP_DATA_FORMAT_MAX` left out as a size marker. */
export const TileMapDataFormat = {
  TILE_MAP_DATA_FORMAT_1: 0,
  TILE_MAP_DATA_FORMAT_2: 1,
  TILE_MAP_DATA_FORMAT_3: 2,
} as const;
