import type * as THREE from 'three';
import { perObject } from '@textscene/utils/perObject';

/** Counts the frames `withWorldFrame` opens, so each has a token of its own. */
let frames = 0;
/** Written only by `withWorldFrame`: the token of the frame that runs, or null outside one. */
let currentFrame: number | null = null;
/** The frame each root was last refreshed in: a token, not a Set a frame, so a frame builds none. */
const refreshedOf = perObject((_root: THREE.Object3D) => ({ frame: 0 }));

/**
 * Runs `draw` on `arg` and `scene`, with its world matrices refreshed once, as Godot's cull sets each once.
 * @perFrame
 */
export function withWorldFrame<A, T>(
  scene: THREE.Object3D,
  draw: (arg: A, scene: THREE.Object3D) => T,
  arg?: A
): T {
  const outer = currentFrame;
  scene.updateMatrixWorld();
  currentFrame = ++frames;
  refreshedOf(scene).frame = currentFrame;
  try {
    return draw(arg as A, scene);
  } finally {
    currentFrame = outer;
  }
}

/**
 * Makes the world matrices of `object` and its subtree current: in a frame, one pass a root.
 * @perFrame
 */
export function refreshWorld(object: THREE.Object3D): void {
  if (currentFrame === null) return object.updateWorldMatrix(true, true);
  const root = rootOf(object);
  const refreshed = refreshedOf(root);
  // At or after, not equal: a nested frame takes a later token, and its refresh holds for the outer one.
  if (refreshed.frame >= currentFrame) return;
  root.updateMatrixWorld();
  refreshed.frame = currentFrame;
}

/**
 * @canonical The top ancestor of an object
 * @perFrame
 */
export function rootOf(object: THREE.Object3D): THREE.Object3D {
  let root = object;
  while (root.parent) root = root.parent;
  return root;
}
