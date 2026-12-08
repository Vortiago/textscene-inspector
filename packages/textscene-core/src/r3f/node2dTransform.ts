/**
 * Maps a Godot `Node2D` transform into three.js: `<group>` props for a local one, and a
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
  type MutableTransform2D,
  type Transform2DColumns,
} from '../godot/math/transform2d.js';

// F is its own inverse, so `F·M1·F · F·M2·F = F·(M1·M2)·F` composes through any
// nesting with no global flip group: Godot `(100, 50)` sits at three.js `(100, -50)`.
// Draw order is `renderOrder`, not depth (`canvasPaintOrder.ts`).
export interface Node2DGroupProps {
  position: Vec3Tuple;
  rotation: Vec3Tuple;
  scale: Vec3Tuple;
  /**
   * Set only for a non-zero `skew`, which Euler rotation and scale cannot express,
   * so the whole local transform is baked into a Matrix4. Consumers apply it
   * through `node2dGroupSpread`.
   */
  matrix?: THREE.Matrix4;
}

export function node2dGroupProps(t: Node2DLocalTransform, z = 0): Node2DGroupProps {
  // `0 - v` (not `-v`) so a zero input stays +0, never -0.
  const position: Vec3Tuple = [t.position.x, 0 - t.position.y, z];
  const rotation: Vec3Tuple = [0, 0, 0 - t.rotation];
  const scale: Vec3Tuple = [t.scale.x, t.scale.y, 1];

  const skew = t.skew ?? 0;
  if (skew === 0) return { position, rotation, scale };

  const matrix = threeMatrixFromTransform2D(transform2DFromParts(t.rotation, t.scale, skew, t.position), z);
  return { position, rotation, scale, matrix };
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
  return new THREE.Matrix4().set(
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
 * The node's global transform in Godot pixels, written into `out`: its world matrix within the frame of its canvas.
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

/**
 * The same local transform as a `Matrix4`, for a consumer composing this item's
 * space with another. Re-deriving it from the discrete props gives a different
 * answer for a sheared item.
 */
export function node2dGroupMatrix(g: Node2DGroupProps): THREE.Matrix4 {
  if (g.matrix) return g.matrix.clone();
  return new THREE.Matrix4().compose(
    new THREE.Vector3(...g.position),
    new THREE.Quaternion().setFromEuler(new THREE.Euler(...g.rotation)),
    new THREE.Vector3(...g.scale)
  );
}

/**
 * Spreadable `<group>` transform props: discrete position/rotation/scale for the
 * common (skew-free) case, or a baked `matrix` with `matrixAutoUpdate=false`
 * when a shear is present (the matrix would otherwise be overwritten from the
 * group's identity position/quaternion/scale each frame).
 */
export function node2dGroupSpread(
  g: Node2DGroupProps
):
  | { position: Vec3Tuple; rotation: Vec3Tuple; scale: Vec3Tuple }
  | { matrix: THREE.Matrix4; matrixAutoUpdate: false } {
  return g.matrix
    ? { matrix: g.matrix, matrixAutoUpdate: false }
    : { position: g.position, rotation: g.rotation, scale: g.scale };
}
