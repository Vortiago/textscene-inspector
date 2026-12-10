import type * as THREE from 'three';
import * as logger from '@textscene/utils/logger';
import { perObject } from '@textscene/utils/perObject';

/** What draws no float colour without the extension, by the warning it gives. */
const WARNINGS = {
  // Godot packs the depth into RGBA8 on such a GPU (`rasterizer_canvas_gles3.cpp:1669`), not yet ported.
  shadows: '[Shadow] this GPU draws no float colour (EXT_color_buffer_float), so 2D shadows do not draw',
  sdf: '[Shadow] this GPU draws no float colour (EXT_color_buffer_float), so the canvas SDF reads 0',
} as const;

/** The effects a renderer has been warned of, written only by `warnWithoutFloatColour`. */
const warnedOf = perObject((_gl: THREE.WebGLRenderer) => new Set<keyof typeof WARNINGS>());

/** Warns once a renderer that `effect` cannot draw on its GPU. */
export function warnWithoutFloatColour(gl: THREE.WebGLRenderer, effect: keyof typeof WARNINGS): void {
  if (gl.extensions.has('EXT_color_buffer_float')) return;
  const effects = warnedOf(gl);
  if (effects.has(effect)) return;
  effects.add(effect);
  logger.warn(WARNINGS[effect]);
}
