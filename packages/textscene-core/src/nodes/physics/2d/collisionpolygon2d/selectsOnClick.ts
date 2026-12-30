import type { ClickedItem } from '../../../../r3f/editRect/selectsOnClick';
import { isPointInPolygon } from '../../../../godot/math/geometry2d';
import type { Vector2 } from '../../../../godot/math/vector';
import { vector2Elements } from '../../../../resources/shapes/packedArray';
import { decodePolygon } from './decodePolygon';

/** collision_polygon_2d.cpp:227-229. */
export function collisionPolygon2DSelectsOnClick({ node }: ClickedItem, local: Vector2): boolean {
  return isPointInPolygon(local, vector2Elements(decodePolygon(node.rawProperties)));
}
