import { CollisionPolygon2DBuildMode } from '../../../../godot/scene/collisionPolygon2d';
import type { ParsedHeading } from '../../../../parser/utils';
import { boolOr, enumOr } from '../../../../parser/valueParsers';
import { parseNode2D } from '../../../base/node2d/parser';
import { decodePolygon } from './decodePolygon';
import type { CollisionPolygon2DProperties } from './types';

const BUILD_MODES = Object.values(CollisionPolygon2DBuildMode);

export function parseCollisionPolygon2D(
  heading: ParsedHeading,
  properties: Record<string, string>
): CollisionPolygon2DProperties {
  return {
    ...parseNode2D(heading, properties),
    polygon: decodePolygon(properties),
    build_mode: enumOr(
      properties.build_mode,
      CollisionPolygon2DBuildMode.BUILD_SOLIDS,
      BUILD_MODES,
      'CollisionPolygon2D build_mode'
    ),
    one_way_collision: boolOr(properties.one_way_collision, false, 'CollisionPolygon2D one_way_collision'),
  };
}
