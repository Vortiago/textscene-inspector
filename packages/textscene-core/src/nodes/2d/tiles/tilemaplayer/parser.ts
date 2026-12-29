/**
 * TileMapLayer parser, which extends the Node2D base parse.
 */

import type { ParsedHeading } from '../../../../parser/utils';
import { parseNode2D } from '../../../base/node2d/parser';
import { boolOr, intOr } from '../../../../parser/valueParsers';
import { decodeTileMapData } from '../shared/tileData';
import { quadrantSizeOr } from '../shared/quadrantSize';
import { TileMapVisibilityMode } from '../../../../godot/scene/tileMap';
import {
  TILE_MAP_LAYER_DEFAULT_PHYSICS_QUADRANT_SIZE,
  TILE_MAP_LAYER_DEFAULT_RENDERING_QUADRANT_SIZE,
} from '../../../../godot/scene/tileMapLayer';
import type { TileMapLayerProperties } from './types';

export function parseTileMapLayer(
  heading: ParsedHeading,
  properties: Record<string, string>
): TileMapLayerProperties {
  const baseProperties = parseNode2D(heading, properties);
  const result: TileMapLayerProperties = {
    ...baseProperties,
    enabled: boolOr(properties.enabled, true),
    occlusion_enabled: boolOr(properties.occlusion_enabled, true),
    collision_enabled: boolOr(properties.collision_enabled, true),
    collision_visibility_mode: intOr(properties.collision_visibility_mode, TileMapVisibilityMode.DEFAULT),
    rendering_quadrant_size: quadrantSizeOr(
      properties.rendering_quadrant_size,
      TILE_MAP_LAYER_DEFAULT_RENDERING_QUADRANT_SIZE
    ),
    physics_quadrant_size: quadrantSizeOr(
      properties.physics_quadrant_size,
      TILE_MAP_LAYER_DEFAULT_PHYSICS_QUADRANT_SIZE
    ),
  };
  if (properties.tile_set) result.tile_set = properties.tile_set;
  if (properties.tile_map_data) result.cells = decodeTileMapData(properties.tile_map_data);
  return result;
}
