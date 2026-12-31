import { colorOr } from '../../../utils/colorParser';
import { v } from '../../../linter/validators/index.js';
import type { PropertyValidator } from '../../../linter/ValidatorRegistry.js';
import type { Rgba } from '../../../godot/math/math.js';
import { quantizeVertexColor } from '../../../godot/rendering/vertexColorQuantize.js';
import { SHAPE_3D_DEBUG_FILL_ALPHA } from '../../../godot/scene/shape3d.js';
import { customDebugColour } from '../../../godot/scene/debugCustomColor.js';

// collision_shape_3d.cpp:247-250
/** `debug/shapes/collision/shape_color`. The reference of `debug_color` prints a placeholder of zeros. */
export const DEFAULT_COLLISION_DEBUG_COLOR: Rgba = Object.freeze({
  r: 0,
  g: 0.6,
  b: 0.7,
  a: 0.42,
});

export function parseDebugColor(raw: string | undefined): Rgba {
  return colorOr(raw, DEFAULT_COLLISION_DEBUG_COLOR);
}

/**
 * The colour of the fill of a collision gizmo whose lines have `color`.
 *
 * @canonical A collision gizmo's fill colour, as its vertices store it
 */
export function debugFillColour(color: Rgba): Rgba {
  return quantizeVertexColor({ ...color, a: color.a * SHAPE_3D_DEBUG_FILL_ALPHA });
}

// ray_cast_3d.cpp:483-486, shape_cast_3d.cpp:565-568
/** @canonical A cast node's debug shape colour */
export function debugShapeColour(customColor: Rgba | undefined): Rgba {
  return customDebugColour(customColor) ?? DEFAULT_COLLISION_DEBUG_COLOR;
}

/**
 * The shared `Color` grammar: 4 arguments (`variant_parser.cpp:914`), each a
 * plain float in any form `rtos_fix` writes (`:2145`). Both setters
 * (collision_shape_2d.cpp:235-241, collision_shape_3d.cpp:252-262) assign bare, and
 * PROPERTY_HINT_NONE (collision_shape_2d.cpp:296, collision_shape_3d.cpp:182) grounds no range.
 */
export const debugColorValidator: PropertyValidator = v.color('debug_color');
