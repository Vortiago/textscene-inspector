import type { TscnNode } from '../../../../parser/types';
import { isPointInPolygon } from '../../../../godot/math/geometry2d';
import type { Vector2 } from '../../../../godot/math/vector';
import { packedOr } from '../../../../parser/valueParsers';
import {
  NO_FLOATS,
  parsePackedVector2Array,
  vector2Elements,
} from '../../../../resources/shapes/packedArray';

/** collision_polygon_2d.cpp:227-229. */
export function collisionPolygon2DSelectsOnClick(node: TscnNode, local: Vector2): boolean {
  const polygon = packedOr(
    node.rawProperties.polygon,
    parsePackedVector2Array,
    NO_FLOATS,
    'CollisionPolygon2D polygon'
  );
  return isPointInPolygon(local, vector2Elements(polygon));
}
