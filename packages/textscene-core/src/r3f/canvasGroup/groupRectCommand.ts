import * as THREE from 'three';
import type { Rect2 } from '../../godot/math/rect2';
import type { CanvasShaderCommand } from '../canvasShader/canvasCommands';

const toItem = new THREE.Matrix4();
const itemBox = new THREE.Box3();

/** The white rect Godot adds to a CanvasGroup, in `item`'s pixels (`renderer_canvas_cull.cpp:231-234`). */
export function groupRectCommand(world: THREE.Box3, item: THREE.Object3D): CanvasShaderCommand {
  toItem.copy(item.matrixWorld).invert();
  itemBox.copy(world).applyMatrix4(toItem);
  const { min, max } = itemBox;
  // The item's y runs up in three and down in Godot.
  return untexturedRect({ x: min.x, y: 0 - max.y, w: max.x - min.x, h: max.y - min.y });
}

/** `canvas_item_add_rect` in white, which reads no texture. */
export function untexturedRect(rect: Rect2): CanvasShaderCommand {
  return { kind: 'rect', region: { rect, source: NO_SOURCE, clipUv: false }, modulate: WHITE };
}

const NO_SOURCE: Rect2 = Object.freeze({ x: 0, y: 0, w: 0, h: 0 });
const WHITE = Object.freeze({ r: 1, g: 1, b: 1, a: 1 });
