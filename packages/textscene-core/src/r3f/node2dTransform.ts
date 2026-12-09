/**
 * Maps a Godot `Node2D` transform into three.js: `<Node2DGroup>` props for a local one, and a
 * `Matrix4` both ways for any `Transform2D`. Godot 2D is `+Y` down with clockwise
 * rotation, and three.js is `+Y` up, so each transform is conjugated by
 * `F = diag(1, -1, 1)`: Y translation and rotation negate, scale stays. One pixel is
 * one world unit, in the z=0 plane.
 */

import * as THREE from 'three';
import { canvasFrameOf } from './canvasFrame';
import type { Node2DLocalTransform } from '../nodes/base/node2d/types';
import type { Vec3Tuple } from './nodeTransform';
import {
  mutableTransform2D,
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
function transform2DFromThreeMatrixInto(out: MutableTransform2D, matrix: THREE.Matrix4): MutableTransform2D {
  const e = matrix.elements;
  out.a = e[0]!;
  out.b = 0 - e[1]!;
  out.c = 0 - e[4]!;
  out.d = e[5]!;
  out.tx = e[12]!;
  out.ty = 0 - e[13]!;
  return out;
}

/** Written by {@link canvasTransformInto} and {@link transform2DWithin}, and read back before each returns. */
const scratchMatrix = new THREE.Matrix4();

/**
 * The world matrix within the frame of its canvas, in Godot pixels.
 * @perFrame
 */
export function canvasTransformInto(out: MutableTransform2D, object: THREE.Object3D): MutableTransform2D {
  const frame = canvasFrameOf(object);
  const matrix = frame
    ? scratchMatrix.copy(frame.matrixWorld).invert().multiply(object.matrixWorld)
    : object.matrixWorld;
  return transform2DFromThreeMatrixInto(out, matrix);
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

/**
 * The matrix of a Node2D's parts as a `<Node2DGroup>` holds them, conjugated by F: Godot's float
 * `Transform2D` (`transform_2d.h:249`), not three's double compose.
 * @perFrame
 */
export function node2dPartsMatrixInto(
  out: THREE.Matrix4,
  position: THREE.Vector3Like,
  rotationZ: number,
  scale: THREE.Vector2Like,
  skew: number
): THREE.Matrix4 {
  const godot = transform2DFromPartsInto(scratchTransform, 0 - rotationZ, scale, skew, {
    x: position.x,
    y: 0 - position.y,
  });
  return threeMatrixFromTransform2DInto(out, godot, position.z);
}

/** The local transform a `<Node2DGroup>` of `g` holds, for a consumer composing its space with another. */
export function node2dGroupMatrix(g: Node2DGroupProps): THREE.Matrix4 {
  const [x, y, z] = g.position;
  const [sx, sy] = g.scale;
  return node2dPartsMatrixInto(new THREE.Matrix4(), { x, y, z }, g.rotation[2], { x: sx, y: sy }, g.skew);
}
