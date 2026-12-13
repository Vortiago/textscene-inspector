import * as THREE from 'three';
import { transformBox } from '../../shaders/pipeline/transformBox';
import type { Rect2 } from '../../godot/math/rect2';
import type { CanvasShaderCommand } from '../canvasShader/canvasCommands';
import { WHITE } from '../../shaders/canvas/canvasInstance';

const toItem = new THREE.Matrix4();
const itemBox = new THREE.Box3();

/**
 * `world` in `object`'s space (`renderer_canvas_cull.cpp:233`). The box is reused by the next call.
 * @perFrame
 */
function boxInSpaceOf(object: THREE.Object3D, world: THREE.Box3): THREE.Box3 {
  toItem.copy(object.matrixWorld).invert();
  return transformBox(itemBox.copy(world), toItem);
}

/**
 * The white rect Godot adds to a CanvasGroup, in `item`'s pixels (`renderer_canvas_cull.cpp:231-234`).
 * @perFrame
 */
export function groupRectCommand(world: THREE.Box3, item: THREE.Object3D): CanvasShaderCommand {
  const { min, max } = boxInSpaceOf(item, world);
  // The item's y runs up in three and down in Godot.
  return untexturedRect({ x: min.x, y: 0 - max.y, w: max.x - min.x, h: max.y - min.y });
}

/** `canvas_item_add_rect` in white, which reads no texture. */
export function untexturedRect(rect: Rect2): CanvasShaderCommand {
  return { kind: 'rect', region: { rect, source: NO_SOURCE, clipUv: false }, modulate: WHITE };
}

const NO_SOURCE: Rect2 = Object.freeze({ x: 0, y: 0, w: 0, h: 0 });
