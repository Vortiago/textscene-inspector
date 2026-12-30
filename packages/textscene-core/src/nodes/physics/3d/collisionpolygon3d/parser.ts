import type { ParsedHeading } from '../../../../parser/utils';
import { boolOr, packedOr, realOr } from '../../../../parser/valueParsers';
import { NO_FLOATS, parsePackedVector2Array } from '../../../../resources/shapes/packedArray';
import { parseNode3D } from '../../../base/node3d/parser';
import { parseDebugColor } from '../../shared/debugColor';
import type { CollisionPolygon3DProperties } from './types';

// collision_polygon_3d.h:40-51
export function parseCollisionPolygon3D(
  heading: ParsedHeading,
  properties: Record<string, string>
): CollisionPolygon3DProperties {
  const { polygon, depth, disabled, debug_color, debug_fill } = properties;
  return {
    ...parseNode3D(heading, properties),
    polygon: packedOr(polygon, parsePackedVector2Array, NO_FLOATS, 'CollisionPolygon3D polygon'),
    depth: realOr(depth, 1, 'CollisionPolygon3D depth'),
    disabled: boolOr(disabled, false, 'CollisionPolygon3D disabled'),
    debugColor: parseDebugColor(debug_color),
    isFilled: boolOr(debug_fill, true, 'CollisionPolygon3D debug_fill'),
  };
}
