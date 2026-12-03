import type * as THREE from 'three';
import * as logger from '@textscene/utils/logger';

/** Written only by `warnWithoutFloatColour`; a renderer leaves it when it is collected. */
const warnedRenderers = new WeakSet<THREE.WebGLRenderer>();

/** Godot packs the depth into RGBA8 on such a GPU (`rasterizer_canvas_gles3.cpp:1669`), not yet ported. */
export function warnWithoutFloatColour(gl: THREE.WebGLRenderer): void {
  if (gl.extensions.has('EXT_color_buffer_float') || warnedRenderers.has(gl)) return;
  warnedRenderers.add(gl);
  logger.warn('[Shadow] this GPU draws no float colour (EXT_color_buffer_float), so 2D shadows do not draw');
}
