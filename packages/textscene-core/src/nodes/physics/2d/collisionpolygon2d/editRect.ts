import type { Rect2 } from '../../../../godot/math/rect2.js';
import { pointBounds } from '../../../../r3f/editRect/pointBounds.js';

/** The `aabb` that `CollisionPolygon2D::set_polygon` keeps (collision_polygon_2d.cpp:172-189, .h:47). */
export function collisionPolygon2DEditRect(polygon: Float32Array): Rect2 {
  const bounds = pointBounds(polygon);
  if (!bounds || (bounds.x === 0 && bounds.y === 0 && bounds.w === 0 && bounds.h === 0)) {
    return { x: -10, y: -10, w: 20, h: 20 };
  }
  return { x: bounds.x - bounds.w * 0.3, y: bounds.y - bounds.h * 0.3, w: bounds.w * 1.6, h: bounds.h * 1.6 };
}
