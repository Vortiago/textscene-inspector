import type * as THREE from 'three';
import {
  attribute,
  float,
  Fn,
  pointUV,
  screenCoordinate,
  screenSize,
  select,
  uniform,
  vec2,
  vec4,
} from 'three/tsl';
import type { Node } from 'three/webgpu';
import type { Float, Vec2, Vec4 } from '../tslTypes.js';
import { drawsGodotRows } from '../pipeline/godotRows.js';
import { casterCameraNow } from '../pipeline/shadowCasters.js';
import type { WrittenBuiltIn } from './emitTemplate.js';
import type { TemplateStageNode } from './templateTree.js';

/** Each `in` global of the vertex stage as the geometry attribute `attributeOf` names. */
export function vertexAttributes(
  stage: TemplateStageNode,
  attributeOf: (name: string) => string = (name) => name
): [string, Node][] {
  return stage.declarations.flatMap((declaration) =>
    declaration.kind === 'global' && declaration.qualifiers.words.includes('in')
      ? declaration.declarators.map(({ name }): [string, Node] => [
          name,
          attribute(attributeOf(name), declaration.type) as unknown as Node,
        ])
      : []
  );
}

/** Moves a clip position, a variable, before it turns to GL's. */
export type ClipStep = (clip: Vec4) => void;

/** Godot's row on GL row 0: the bottom (three's), the top (a 2D frame), or the camera's (`godotRows.ts`). */
export type TargetRows = 'flipped' | 'godot' | 'camera';

/** Whether the draw's camera turns Godot's top row to GL row 0. A caster draws through its light's camera. */
const cameraDrawsGodotRows = uniform(0)
  .setName('cameraDrawsGodotRows')
  .onObjectUpdate(({ camera }) => (drawsGodotRows(casterCameraNow() ?? (camera as THREE.Camera)) ? 1 : 0))
  .equal(1);

/** What turns a clip position to GL's: a move before the turn, and the target's rows. */
export interface ClipTurn {
  readonly step?: ClipStep | null;
  readonly rows?: TargetRows;
}

/** Vulkan's y down and Godot's reversed depth (`render_scene_data_rd.cpp:83`) as GL's, built once. */
export function glClipPosition(
  position: Node,
  vulkanClip: Vec4,
  { step, rows = 'flipped' }: ClipTurn = {}
): Node {
  return turnedClip(position, vulkanClip, step, (clip) => glClip(clip as unknown as Node, rows));
}

/** Vulkan's clip position as GL's on a target of `rows`: y turned, depth from 0..1 to -1..1. */
export function glClip(position: Node, rows: TargetRows): Node {
  const clip = position as unknown as Vec4;
  return vec4(
    clip.x,
    glClipY(clip.y as unknown as Node, rows) as never,
    clip.w.sub(clip.z.mul(2)),
    clip.w
  ) as unknown as Node;
}

/** Vulkan's clip `y`, which points down, as GL's on a target of `rows`. */
export function glClipY(y: Node, rows: TargetRows): Node {
  return byRows(rows, y, (y as unknown as Float).negate() as unknown as Node);
}

/** `fromTop` as a target of `rows` stores it: `last` is its last row, 1 for a UV. */
export function storedRow(fromTop: Node, last: Node, rows: TargetRows): Node {
  return byRows(
    rows,
    fromTop,
    (last as unknown as Float).sub(fromTop as unknown as Float) as unknown as Node
  );
}

/** `godot` on a target of Godot's rows, `flipped` on a target that stores its top row last. */
function byRows(rows: TargetRows, godot: Node, flipped: Node): Node {
  if (rows === 'godot') return godot;
  if (rows === 'flipped') return flipped;
  return select(cameraDrawsGodotRows, godot as never, flipped as never) as unknown as Node;
}

/** `position` after `step`, kept in `godotClip`, then turned to GL's clip position by `toGl`, built once. */
export function turnedClip(
  position: Node,
  godotClip: Vec4,
  step: ClipStep | null | undefined,
  toGl: (clip: Vec4) => Node
): Node {
  return Fn(() => {
    const clip = (position as unknown as Vec4).toVar();
    step?.(clip as unknown as Vec4);
    godotClip.assign(clip);
    return toGl(clip as unknown as Vec4);
  })() as unknown as Node;
}

/** Vulkan's `gl_FragCoord`: the pixel position from the top row, Godot's depth and 1 / w. */
export function vulkanFragCoord(clip: Vec4, rows: TargetRows = 'flipped'): Node {
  const pixel = vec2(screenCoordinate.x, rowFromTop(rows) as never);
  return vec4(pixel, clip.z.div(clip.w), clip.w.reciprocal()) as unknown as Node;
}

/** The fragment's row from Godot's top row on a target of `rows`. */
export function rowFromTop(rows: TargetRows): Node {
  // three's `screenCoordinate` counts from GL's last row, so a target of Godot's rows counts back.
  return byRows(
    rows,
    screenSize.y.sub(screenCoordinate.y) as unknown as Node,
    screenCoordinate.y as unknown as Node
  );
}

/** The `gl_PointSize` write of native points: three's GLSL builder writes 1 (`GLSLNodeBuilder.js:1749`). */
export const NATIVE_POINT_SIZE: WrittenBuiltIn = {
  name: 'gl_PointSize',
  type: 'float',
  initial: float(1) as unknown as Node,
  store: () => undefined,
};

/**
 * Vulkan's `gl_PointCoord`, read as GL's: both start at the top row.
 * @canonical gl_PointCoord with Vulkan's top-left origin
 */
export function vulkanPointCoord(): Node {
  const uv = pointUV as unknown as Vec2;
  return vec2(uv.x, float(1).sub(uv.y)) as unknown as Node;
}
