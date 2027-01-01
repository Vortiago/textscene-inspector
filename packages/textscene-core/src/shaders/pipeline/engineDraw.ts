import type * as THREE from 'three';

/** The userData flag of a mesh that draws for the engine, such as the sky: no object of Godot's. */
export const ENGINE_DRAW_FLAG = 'tscnEngineDraw';

/** The sky and pass sentinels in the scene tree. Its root can be a host's mesh. @perFrame */
export function isEngineMesh(object: THREE.Object3D): boolean {
  return object.userData[ENGINE_DRAW_FLAG] === true;
}

/**
 * The sky, or three's background, which joins the list with no parent (r187 `WebGLBackground.js`).
 * @perFrame
 */
export function isEngineDraw(object: THREE.Object3D): boolean {
  return !object.parent || isEngineMesh(object);
}
