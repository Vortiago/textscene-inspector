import { rgbaEquals, type Rgba } from '../math/math.js';

// path_3d.h:42, ray_cast_3d.h:56, shape_cast_3d.h:58
const EMPTY_DEBUG_COLOR: Rgba = Object.freeze({ r: 0, g: 0, b: 0, a: 1 });

/** @canonical A node's custom debug colour, undefined for Godot's empty default */
export function customDebugColour(color: Rgba | undefined): Rgba | undefined {
  return color && !rgbaEquals(color, EMPTY_DEBUG_COLOR) ? color : undefined;
}
