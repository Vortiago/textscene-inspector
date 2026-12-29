/** TileMapLayer (Godot 4.3+): a single tile layer with its own tile data. */

import type { Node2DProperties } from '../../../base/node2d/types';
import type { PlacedCell } from '../shared/tileData';

export interface TileMapLayerProperties extends Node2DProperties {
  /** TileSet reference, `SubResource("...")` or `ExtResource("...")`, verbatim. */
  tile_set?: string;
  /** Whether the layer renders (TileMapLayer.enabled, default true). */
  enabled: boolean;
  /** Whether the layer's tiles cast their occluders (`tile_map_layer.cpp:460`). */
  occlusion_enabled: boolean;
  /** Whether the layer's tiles make physics bodies. */
  // tile_map_layer.cpp:755
  collision_enabled: boolean;
  /** A `TileMapVisibilityMode`, or any integer a scene stores, which shows no shapes. */
  collision_visibility_mode: number;
  /** The cells each rendering quadrant holds along an axis (`rendering_quadrant_size`, default 16). */
  rendering_quadrant_size: number;
  /** The cells along an axis whose collision polygons Godot merges into bodies. */
  physics_quadrant_size: number;
  /**
   * Whether the layer instantiates its scene tiles. False on the layer a TileMap stands in for: the
   * TileMap holds the instances of all its layers (`tile_map_layer.cpp:1645-1652`). Not a Godot property.
   */
  drawsSceneTiles?: boolean;
  /** Cells decoded from `tile_map_data` at parse time, or null when undecodable (degrade). */
  cells?: PlacedCell[] | null;
}
