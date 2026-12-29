import { CollisionPolygon2DBuildMode } from '../../../../godot/scene/collisionPolygon2d';
import type { ParsedHeading } from '../../../../parser/utils';
import { boolOr, enumOr, packedOr } from '../../../../parser/valueParsers';
import { NO_FLOATS, parsePackedVector2Array } from '../../../../resources/shapes/packedArray';
import { parseNode2D } from '../../../base/node2d/parser';
import type { CollisionPolygon2DProperties } from './types';

const BUILD_MODES = Object.values(CollisionPolygon2DBuildMode);

export function parseCollisionPolygon2D(
  heading: ParsedHeading,
  properties: Record<string, string>
): CollisionPolygon2DProperties {
  return {
    ...parseNode2D(heading, properties),
    polygon: packedOr(properties.polygon, parsePackedVector2Array, NO_FLOATS, 'CollisionPolygon2D polygon'),
    build_mode: enumOr(
      properties.build_mode,
      CollisionPolygon2DBuildMode.BUILD_SOLIDS,
      BUILD_MODES,
      'CollisionPolygon2D build_mode'
    ),
    one_way_collision: boolOr(properties.one_way_collision, false, 'CollisionPolygon2D one_way_collision'),
  };
}
