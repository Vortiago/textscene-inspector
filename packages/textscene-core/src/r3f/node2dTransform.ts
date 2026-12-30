import * as THREE from 'three';
import { truncate } from '@textscene/utils/truncate';
import { canvasFrameOf, isCanvasRootGroup } from './canvasFrame';
import type { Node2DLocalTransform } from '../nodes/base/node2d/types';
import type { Vec3Tuple } from './nodeTransform';
import {
  copyTransform2DInto,
  multiplyTransform2DInto,
  mutableTransform2D,
  TRANSFORM2D_IDENTITY,
  transform2DFromParts,
  transform2DFromPartsInto,
  type MutableTransform2D,
  type Transform2DColumns,
} from '../godot/math/transform2d.js';

// F is its own inverse, so `F·M1·F · F·M2·F = F·(M1·M2)·F` composes through any
// nesting with no global flip group: Godot `(100, 50)` sits at three.js `(100, -50)`.
// Draw order is `renderOrder`, not depth (`canvasPaintOrder.ts`).
/** The props of a `<Node2DGroup>`, which composes them as Godot does. */
export interface Node2DGroupProps {
  position: Vec3Tuple;
  rotation: Vec3Tuple;
  scale: Vec3Tuple;
  skew: number;
}

export function node2dGroupProps(t: Node2DLocalTransform, z = 0): Node2DGroupProps {
  // `0 - v` (not `-v`) so a zero input stays +0, never -0.
  return {
    position: [t.position.x, 0 - t.position.y, z],
    rotation: [0, 0, 0 - t.rotation],
    scale: [t.scale.x, t.scale.y, 1],
    skew: t.skew ?? 0,
  };
}

/**
 * {@link node2dGroupProps} of a hand-built or partly parsed bag, each absent part at its
 * `node_2d.h:39-42` default, as {@link node2DLocalTransform} fills it.
 */
export function node2dGroupPropsOf(parts: Partial<Node2DLocalTransform>): Node2DGroupProps {
  return node2dGroupProps({
    position: parts.position ?? { x: 0, y: 0 },
    rotation: parts.rotation ?? 0,
    scale: parts.scale ?? { x: 1, y: 1 },
    skew: parts.skew,
  });
}

/**
 * Writes a Godot canvas point `(x, y)` at `offset` as the three point `(x, -y, 0)` of a Node2D
 * group's local space. A gizmo that builds line segments in a Float32Array calls it for each vertex.
 * `0 - y`, not `-y`, keeps a zero y at +0.
 */
export function writeGodotPointAsThree(out: Float32Array, offset: number, x: number, y: number): void {
  out[offset] = x;
  out[offset + 1] = 0 - y;
  out[offset + 2] = 0;
}

/**
 * A Node2D's local `Transform2D`, each absent part at its `node_2d.h:39-42` default: position
 * `(0, 0)`, rotation 0, scale `(1, 1)` and skew 0. A hand-built bag may skip the parser that
 * fills them.
 */
export function node2DLocalTransform(parts: Partial<Node2DLocalTransform>): Transform2DColumns {
  return transform2DFromParts(
    parts.rotation ?? 0,
    parts.scale ?? { x: 1, y: 1 },
    parts.skew ?? 0,
    parts.position ?? { x: 0, y: 0 }
  );
}

/**
 * `t` conjugated by F at depth `z`: Godot's `columns[0] = (a, b)`, `columns[1] = (c, d)` and
 * `columns[2] = (tx, ty)` become `[a, -c, tx; -b, d, -ty]`. Baked whole, so a shear survives.
 */
export function threeMatrixFromTransform2D(t: Transform2DColumns, z = 0): THREE.Matrix4 {
  return threeMatrixFromTransform2DInto(new THREE.Matrix4(), t, z);
}

/**
 * {@link threeMatrixFromTransform2D} written into `out`.
 * @perFrame
 */
export function threeMatrixFromTransform2DInto(
  out: THREE.Matrix4,
  t: Transform2DColumns,
  z: number
): THREE.Matrix4 {
  return out.set(
    t.a,
    -t.c,
    0,
    t.tx,
    // `0 - ty` (not `-ty`) so a zero origin stays +0, as in `node2dGroupProps`.
    -t.b,
    t.d,
    0,
    0 - t.ty,
    0,
    0,
    1,
    z,
    0,
    0,
    0,
    1
  );
}

/**
 * The Godot `Transform2D` behind a matrix in the conjugated space, the inverse of
 * {@link threeMatrixFromTransform2D}: F is its own inverse, so the 2x2's off-diagonal terms flip
 * sign and the Y translation negates.
 */
export function transform2DFromThreeMatrix(matrix: THREE.Matrix4): Transform2DColumns {
  return transform2DFromThreeMatrixInto(mutableTransform2D(), matrix);
}

/**
 * {@link transform2DFromThreeMatrix} written into `out`, for a render that allocates nothing.
 * @perFrame
 */
export function transform2DFromThreeMatrixInto(
  out: MutableTransform2D,
  matrix: THREE.Matrix4
): MutableTransform2D {
  const e = matrix.elements;
  out.a = e[0]!;
  out.b = 0 - e[1]!;
  out.c = 0 - e[4]!;
  out.d = e[5]!;
  out.tx = e[12]!;
  out.ty = 0 - e[13]!;
  return out;
}

/** Written by {@link transform2DWithin}, and read back before it returns. */
const scratchMatrix = new THREE.Matrix4();

/** Written only by {@link canvasTransformInto}, emptied before it returns. */
const chain: THREE.Object3D[] = [];
const scratchLocal = mutableTransform2D();

/**
 * Its transform in its canvas frame, multiplied in float from the top (renderer_canvas_cull.cpp:365).
 * @perFrame
 */
export function canvasTransformInto(out: MutableTransform2D, object: THREE.Object3D): MutableTransform2D {
  pushCanvasChain(chain, object);
  copyTransform2DInto(out, TRANSFORM2D_IDENTITY);
  for (let index = chain.length - 1; index >= 0; index--) multiplyByLocal(out, chain[index]!);
  truncate(chain, 0);
  return out;
}

/**
 * Pushes `object` and its ancestors below its canvas, innermost first, and returns `canvasObjectOf`.
 * @perFrame
 */
export function pushCanvasChain(into: THREE.Object3D[], object: THREE.Object3D): THREE.Object3D | null {
  const frame = canvasFrameOf(object);
  into.push(object);
  let above = object.parent;
  for (; above && isBelowCanvas(above, frame); above = above.parent) into.push(above);
  return above;
}

/**
 * The object whose space is the canvas of `object`, or null for the world itself.
 * @perFrame
 */
export function canvasObjectOf(object: THREE.Object3D): THREE.Object3D | null {
  const frame = canvasFrameOf(object);
  let above = object.parent;
  while (above && isBelowCanvas(above, frame)) above = above.parent;
  return above;
}

/**
 * Whether `above` is below the canvas: a canvas root's group cancels its ancestors, so the walk ends there.
 * @perFrame
 */
function isBelowCanvas(above: THREE.Object3D, frame: THREE.Object3D | null): boolean {
  return above !== frame && !isCanvasRootGroup(above);
}

/** @perFrame */
export function multiplyByLocal(out: MutableTransform2D, object: THREE.Object3D): MutableTransform2D {
  return multiplyTransform2DInto(out, out, transform2DFromThreeMatrixInto(scratchLocal, object.matrix));
}

/**
 * The transform of `object` within `ancestor` in Godot pixels, or null where `ancestor` is not
 * above it. The product of the local matrices between the two, not a world matrix through an
 * inverse: a node then keeps the transform its file stores, to the last bit.
 *
 * @canonical The transform of a drawn 2D node within a drawn ancestor
 */
export function transform2DWithin(
  object: THREE.Object3D,
  ancestor: THREE.Object3D
): Transform2DColumns | null {
  scratchMatrix.copy(object.matrix);
  for (let above = object.parent; above !== ancestor; above = above.parent) {
    if (!above) return null;
    scratchMatrix.premultiply(above.matrix);
  }
  return transform2DFromThreeMatrix(scratchMatrix);
}

/** Written by {@link node2dPartsMatrixInto}, and read back before it returns. */
const scratchTransform = mutableTransform2D();
/** Written by {@link node2dPartsMatrixInto}, and read back before it returns. */
const scratchGodotOrigin = { x: 0, y: 0 };

/**
 * The matrix of a Node2D's F-conjugated parts: Godot's float `Transform2D` (`transform_2d.h:249`).
 * @perFrame
 */
export function node2dPartsMatrixInto(
  out: THREE.Matrix4,
  position: THREE.Vector3Like,
  rotationZ: number,
  scale: THREE.Vector2Like,
  skew: number
): THREE.Matrix4 {
  scratchGodotOrigin.x = position.x;
  scratchGodotOrigin.y = 0 - position.y;
  const godot = transform2DFromPartsInto(scratchTransform, 0 - rotationZ, scale, skew, scratchGodotOrigin);
  return threeMatrixFromTransform2DInto(out, godot, position.z);
}

/** The local transform a `<Node2DGroup>` of `g` holds, for a consumer composing its space with another. */
export function node2dGroupMatrix(g: Node2DGroupProps): THREE.Matrix4 {
  const [x, y, z] = g.position;
  const [sx, sy] = g.scale;
  return node2dPartsMatrixInto(new THREE.Matrix4(), { x, y, z }, g.rotation[2], { x: sx, y: sy }, g.skew);
}
