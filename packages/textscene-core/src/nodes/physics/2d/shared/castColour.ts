import { valueGrey } from '../../../../godot/math/color';
import type { Rgba } from '../../../../godot/math/math';
import { DEFAULT_COLLISION_DEBUG_COLOR } from '../../shared/debugColor';

// ray_cast_2d.cpp:227, shape_cast_2d.cpp:230
/** @canonical The debug colour of a 2D cast */
export function castColour(isEnabled: boolean): Rgba {
  return isEnabled ? DEFAULT_COLLISION_DEBUG_COLOR : valueGrey(DEFAULT_COLLISION_DEBUG_COLOR);
}
