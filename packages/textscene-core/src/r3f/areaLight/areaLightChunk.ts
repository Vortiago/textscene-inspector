/**
 * Godot 4.7.2's area light in three's rect area light chunks: `light_process_area`
 * (`scene_forward_lights_inc.glsl:958-1312`) in place of three's clipped-sphere approximation, on
 * Godot's LTC tables. Each light's facing, range, attenuation, specular amount and place in the
 * area light atlas reach the program through `areaLightFalloff.ts`, and its shadow through
 * `GODOT_AREA_SHADOW`, which the positional shadow lookups define (`positionalShadowChunk.ts`).
 */

/*
 * The light function is derived from Godot Engine (`servers/rendering/renderer_rd/shaders/
 * scene_forward_lights_inc.glsl`), used under the MIT licence:
 *
 *   Copyright (c) 2014-present Godot Engine contributors (see AUTHORS.md).
 *   Copyright (c) 2007-2014 Juan Linietsky, Ariel Manzur.
 *
 * See THIRD-PARTY-NOTICES.md for the full notice.
 */

import * as THREE from 'three';

export type AreaLightChunkName =
  'lights_pars_begin' | 'lights_physical_pars_fragment' | 'lights_fragment_begin';

/** Godot's integral, which only the patched `lights_physical_pars_fragment` holds. */
const AREA_LIGHT_MARK = 'godotLtcIntegral(';

/**
 * Whether three's chunks hold Godot's area light. Godot's LTC tables go in only then: three's own
 * area light reads its tables in another layout.
 */
export function isGodotAreaLightInstalled(): boolean {
  return THREE.ShaderChunk.lights_physical_pars_fragment.includes(AREA_LIGHT_MARK);
}
