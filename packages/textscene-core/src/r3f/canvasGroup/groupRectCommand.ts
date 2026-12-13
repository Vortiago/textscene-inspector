import * as THREE from 'three';
import { transformBox } from '../../shaders/pipeline/transformBox';
import { rect2SetInto, ZERO_RECT } from '../../godot/math/rect2';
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
export function fitGroupRectInto(
  commands: GroupRectCommands,
  world: THREE.Box3,
  item: THREE.Object3D
): GroupRectCommands {
  const { min, max } = boxInSpaceOf(item, world);
  // The item's y runs up in three and down in Godot.
  rect2SetInto(commands[0].region.rect, min.x, 0 - max.y, max.x - min.x, max.y - min.y);
  return commands;
}

type GroupRectCommands = readonly [Extract<CanvasShaderCommand, { kind: 'rect' }>];

/** One side's white rect. The side keeps its command list while each draw fits a new box. */
export function groupRectCommands(): GroupRectCommands {
  const rect = { x: 0, y: 0, w: 1, h: 1 };
  return [{ kind: 'rect', region: { rect, source: ZERO_RECT, clipUv: false }, modulate: WHITE }];
}
