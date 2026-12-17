import type { ClickedItem } from '../../../r3f/editRect/selectsOnClick';
import { isPointInPolygon } from '../../../godot/math/geometry2d';
import { vector2Sub, type Vector2 } from '../../../godot/math/vector';
import { vector2Elements } from '../../../resources/shapes/packedArray';
import type { Polygon2DProperties } from './types';

/** polygon_2d.cpp:95-101: the outline less its internal vertices, moved by `offset`. */
export function polygon2DSelectsOnClick({ node }: ClickedItem, local: Vector2): boolean {
  const { polygon, offset, internalVertexCount } = node.properties as Polygon2DProperties;
  const points = vector2Elements(polygon);
  const outline = points.slice(0, Math.max(points.length - internalVertexCount, 0));
  return isPointInPolygon(vector2Sub(local, offset), outline);
}
