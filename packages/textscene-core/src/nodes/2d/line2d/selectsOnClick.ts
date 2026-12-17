import type { ClickedItem } from '../../../r3f/editRect/selectsOnClick';
import { isNearSegment } from '../../../godot/math/geometry2d';
import type { Vector2 } from '../../../godot/math/vector';
import { vector2Elements } from '../../../resources/shapes/packedArray';
import type { Line2DProperties } from './types';

/** line_2d.cpp:57-75: within half the width and the tolerance of a segment, or the closing one. */
export function line2DSelectsOnClick({ node }: ClickedItem, local: Vector2, tolerance: number): boolean {
  const { points: packed, width, closed } = node.properties as Line2DProperties;
  const points = vector2Elements(packed);
  const reach = width / 2 + tolerance;
  for (let i = 0; i < points.length - 1; i++) {
    if (isNearSegment(local, points[i]!, points[i + 1]!, reach)) return true;
  }
  return closed && points.length > 2 && isNearSegment(local, points[0]!, points[points.length - 1]!, reach);
}
