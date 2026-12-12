import type * as THREE from 'three';

/** Marks the draw of a GPU particle system, which no height field draws (`renderer_scene_cull.cpp:4006`). */
export const PARTICLE_DRAW_USER_DATA = Object.freeze({ isParticleDraw: true });

/** @perFrame */
export function isParticleDraw(object: THREE.Object3D): boolean {
  return object.userData.isParticleDraw === true;
}
