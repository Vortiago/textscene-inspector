import { darkened, valueGrey } from '../../../../godot/math/color';
import type { Rgba } from '../../../../godot/math/math';
import { roleColour } from '../../../../resources/shapes/shape2d/drawing';

const DISABLED_ALPHA_FACTOR = 0.5;

// collision_shape_2d.cpp:98
/** The colour the shape draws in: the debug colour, or its value as a grey at half the alpha when disabled. */
export function drawColour(debugColour: Rgba, isDisabled: boolean): Rgba {
  if (!isDisabled) return debugColour;
  return { ...valueGrey(debugColour), a: debugColour.a * DISABLED_ALPHA_FACTOR };
}

const DISABLED_ARROW_DARKENING = 0.25;

// collision_shape_2d.cpp:113
export function oneWayArrowColour(debugColour: Rgba, isDisabled: boolean): Rgba {
  const arrow = roleColour('inverted', debugColour);
  return isDisabled ? darkened(arrow, DISABLED_ARROW_DARKENING) : arrow;
}
