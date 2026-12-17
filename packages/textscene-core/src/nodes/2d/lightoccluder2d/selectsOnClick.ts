import type { ClickedItem } from '../../../r3f/editRect/selectsOnClick';
import { isNearSegment, isPointInPolygon } from '../../../godot/math/geometry2d';
import type { Vector2 } from '../../../godot/math/vector';
import { LIGHT_OCCLUDER_2D_LINE_GRAB_WIDTH } from '../../../godot/scene/lightOccluder2d';
import { OCCLUDER_POLYGON_2D } from '../../../resources/shapes/occluderpolygon2d/decode';
import { vector2Elements } from '../../../resources/shapes/packedArray';
import type { LightOccluder2DProperties } from './types';

/** light_occluder_2d.cpp:224-226 over :70-86: inside a closed polygon, near an open one's segments. */
export function lightOccluder2DSelectsOnClick(
  { node, resourceOf }: ClickedItem,
  local: Vector2,
  tolerance: number
): boolean {
  const occluder = resourceOf((node.properties as LightOccluder2DProperties).occluder, OCCLUDER_POLYGON_2D);
  if (!occluder) return false;
  const points = vector2Elements(occluder.polygon);
  if (occluder.isClosed) return isPointInPolygon(local, points);
  const reach = LIGHT_OCCLUDER_2D_LINE_GRAB_WIDTH / 2 + tolerance;
  for (let i = 0; i < points.length - 1; i++) {
    if (isNearSegment(local, points[i]!, points[i + 1]!, reach)) return true;
  }
  return false;
}
