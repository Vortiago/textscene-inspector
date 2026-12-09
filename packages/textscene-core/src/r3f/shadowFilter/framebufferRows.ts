/**
 * The height of the framebuffer a render draws into, which the soft shadow filter reads to count a
 * fragment's rows from the top, as Vulkan's `gl_FragCoord` does in Godot. WebGL counts them from the
 * bottom. Godot turns its PCF kernel per fragment by a hash of that position
 * (`scene_forward_lights_inc.glsl:292-298`, `:343-350`), so the same rows give the same dither.
 */

import * as THREE from 'three';
import { installLitUniform, installedUniformValue } from '../../shaders/uniforms/litUniform.js';

/** The uniform the lookups read the height from. */
export const FRAMEBUFFER_HEIGHT_UNIFORM = 'godotFramebufferHeight';

const installedHeight = installedUniformValue(FRAMEBUFFER_HEIGHT_UNIFORM);

/** One buffer every material's clone shares (three r187 `UniformsUtils.js:43-64`), kept across a reload. */
const framebufferHeight = installedHeight instanceof Float32Array ? installedHeight : new Float32Array(1);

/** Written only by `writeFramebufferHeight`, which reads it at once. */
const drawingBufferSize = new THREE.Vector2();

/**
 * Gives every built-in lit material and `UniformsLib.lights` the height, for every program compiled
 * after the call.
 */
export function installFramebufferHeightUniform(): void {
  installLitUniform(FRAMEBUFFER_HEIGHT_UNIFORM, framebufferHeight);
}

/**
 * Records the height of the framebuffer `renderer` draws into now.
 * @perFrame
 */
export function writeFramebufferHeight(renderer: THREE.WebGLRenderer): void {
  const target = renderer.getRenderTarget();
  framebufferHeight[0] = target ? target.height : renderer.getDrawingBufferSize(drawingBufferSize).y;
}
