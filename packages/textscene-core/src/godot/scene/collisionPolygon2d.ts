/** Godot 4.6.3's CollisionPolygon2D facts a scene's properties carry. */

import { enumNamesByValue } from '../classdb/enumNames.js';
import type { Rgba } from '../math/math.js';

/** `CollisionPolygon2D::BuildMode` (`scene/2d/physics/collision_polygon_2d.h:41-44`). */
export const CollisionPolygon2DBuildMode = {
  BUILD_SOLIDS: 0,
  BUILD_SEGMENTS: 1,
} as const;

/** Each build mode by its integer, spelled as its full constant (`collision_polygon_2d.cpp:308`). */
export const COLLISION_POLYGON_2D_BUILD_MODE_NAMES = enumNamesByValue(CollisionPolygon2DBuildMode);

/** The colour before the first convex piece, whose hue each piece moves on by the step. */
// collision_polygon_2d.cpp:137
export const COLLISION_POLYGON_2D_FIRST_COLOR: Rgba = Object.freeze({ r: 0.4, g: 0.9, b: 0.1, a: 1 });
export const COLLISION_POLYGON_2D_HUE_STEP = 0.738;
export const COLLISION_POLYGON_2D_PIECE_ALPHA = 0.5;
