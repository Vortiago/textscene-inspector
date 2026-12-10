import * as THREE from 'three';
import { installLitUniform, installedUniformValue } from '../../shaders/uniforms/litUniform.js';
import { drawsGodotRows } from '../../shaders/pipeline/godotRows.js';

/** The uniform the lookups read: Godot's row from the top is `[0] + [1] * gl_FragCoord.y`. */
export const FRAMEBUFFER_ROWS_UNIFORM = 'godotFramebufferRows';

const installedRows = installedUniformValue(FRAMEBUFFER_ROWS_UNIFORM);

/** One buffer every material's clone shares (three r187 `UniformsUtils.js:43-64`), kept across a reload. */
const framebufferRows = installedRows instanceof Float32Array ? installedRows : new Float32Array(2);

/** Written only by `writeFramebufferRows`, which reads it at once. */
const drawingBufferSize = new THREE.Vector2();

/** Gives the rows to every built-in lit material and `UniformsLib.lights` compiled after the call. */
export function installFramebufferRowsUniform(): void {
  installLitUniform(FRAMEBUFFER_ROWS_UNIFORM, framebufferRows);
}

/**
 * The PCF hash reads rows from the top, as Godot's (`scene_forward_lights_inc.glsl:292-298`).
 * @perFrame
 */
export function writeFramebufferRows(renderer: THREE.WebGLRenderer, camera: THREE.Camera): void {
  if (drawsGodotRows(camera)) {
    framebufferRows[0] = 0;
    framebufferRows[1] = 1;
    return;
  }
  const target = renderer.getRenderTarget();
  framebufferRows[0] = target ? target.height : renderer.getDrawingBufferSize(drawingBufferSize).y;
  framebufferRows[1] = -1;
}
