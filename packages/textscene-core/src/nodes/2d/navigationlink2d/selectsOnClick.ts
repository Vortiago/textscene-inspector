import type { ClickedItem } from '../../../r3f/editRect/selectsOnClick';
import { closestPointToSegment } from '../../../godot/math/geometry2d';
import { vector2DistanceTo, VECTOR2_ZERO, type Vector2 } from '../../../godot/math/vector';
import { parseOptionalVector2 } from '../../../parser/valueParsers';

/** navigation_link_2d.cpp:148-151, with Vector2() ends by default (navigation_link_2d.h:43-44). */
export function navigationLink2DSelectsOnClick(
  { node }: ClickedItem,
  local: Vector2,
  tolerance: number
): boolean {
  const start = parseOptionalVector2(node.rawProperties.start_position) ?? VECTOR2_ZERO;
  const end = parseOptionalVector2(node.rawProperties.end_position) ?? VECTOR2_ZERO;
  return vector2DistanceTo(local, closestPointToSegment(local, start, end)) < tolerance;
}
