/**
 * The tint of a light's editor icon. Godot draws the icon in the light colour at full HSV value,
 * so a dim light still has a bright icon (`light_3d_gizmo_plugin.cpp:150-155`).
 */

import { correlatedLightColor } from '../../../../godot/scene/light';
import { colorHue, colorSaturation, hsvToRgb } from '../../../../godot/math/color';
import type { Rgba } from '../../../../godot/math/math';
import type { TscnNode } from '../../../../parser/types';
import { parseColor } from '../../../../utils/colorParser';
import type { Node3DProperties } from '../../../base/node3d/types';
import type { BaseLightProperties } from './types';

// light_3d_gizmo_plugin.cpp:150-155
export function lightIconModulate(light: TscnNode, physical = false): Rgba {
  const properties = light.properties as Node3DProperties & BaseLightProperties;
  const base = parseColor(properties.light_color);
  const color = physical ? correlatedLightColor(base, properties.light_temperature) : base;
  return hsvToRgb(colorHue(color), colorSaturation(color), 1);
}
