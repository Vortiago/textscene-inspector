import type { ClickedItem } from '../../../../r3f/editRect/selectsOnClick';
import type { Vector2 } from '../../../../godot/math/vector';
import { SHAPE_2D_HIT } from '../../../../resources/shapes/shape2d/selectsOnClick';
import type { CollisionShape2DProperties } from './types';

/** collision_shape_2d.cpp:163-169: the shape's own test, none without a shape. */
export function collisionShape2DSelectsOnClick(
  { node, resourceOf }: ClickedItem,
  local: Vector2,
  tolerance: number
): boolean {
  const hit = resourceOf((node.properties as CollisionShape2DProperties).shape, SHAPE_2D_HIT);
  return hit !== null && hit(local, tolerance);
}
