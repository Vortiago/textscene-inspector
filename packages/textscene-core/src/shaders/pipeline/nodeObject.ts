import type * as THREE from 'three';

/** The part of three's `WebGLNodesHandler` that a draw outside the render list calls. */
interface ObjectHook {
  setObject(object: THREE.Object3D, material: THREE.Material): void;
}

/** Written only by `registerNodesHandler`: three gives no getter (`WebGLRenderer.js:1077`). */
// eslint-disable-next-line no-restricted-syntax -- `registerNodesHandler` writes it, so no read builds a value and perObject does not fit.
const handlers = new WeakMap<THREE.WebGLRenderer, ObjectHook>();

export function registerNodesHandler(renderer: THREE.WebGLRenderer, handler: ObjectHook): void {
  handlers.set(renderer, handler);
}

/**
 * The nodes handler of `renderer`, for a draw that runs the handler's steps itself.
 * @perFrame
 */
export const nodesHandlerOf = (renderer: THREE.WebGLRenderer): unknown => handlers.get(renderer);

/**
 * Whether `renderer` holds a nodes handler.
 * @perFrame
 */
export const hasNodesHandler = (renderer: THREE.WebGLRenderer): boolean => handlers.has(renderer);

/**
 * Points the handler at `object` before a node material's draw (`WebGLRenderer.js:2170`).
 * @perFrame
 */
export function setNodeObject(
  renderer: THREE.WebGLRenderer,
  object: THREE.Object3D,
  material: THREE.Material
): void {
  if ((material as { isNodeMaterial?: boolean }).isNodeMaterial)
    handlers.get(renderer)?.setObject(object, material);
}
