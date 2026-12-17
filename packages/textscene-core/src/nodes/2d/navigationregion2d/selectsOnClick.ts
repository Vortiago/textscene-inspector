import type { ClickedItem } from '../../../r3f/editRect/selectsOnClick';
import { isPointInPolygon } from '../../../godot/math/geometry2d';
import type { Vector2 } from '../../../godot/math/vector';
import { NAVIGATION_POLYGON_OUTLINES } from '../../../resources/navigation/navigationpolygon/outlines';
import type { NavigationRegion2DProperties } from './types';

/** navigation_region_2d.cpp:150-152 over navigation_polygon.cpp:67-80: inside an outline of three or more. */
export function navigationRegion2DSelectsOnClick({ node, resourceOf }: ClickedItem, local: Vector2): boolean {
  const reference = (node.properties as NavigationRegion2DProperties).navigationPolygon;
  const outlines = resourceOf(reference, NAVIGATION_POLYGON_OUTLINES) ?? [];
  return outlines.some((outline) => outline.length >= 3 && isPointInPolygon(local, outline));
}
